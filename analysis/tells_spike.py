"""Spike: do *tells* exist? (review #2, step 1). Prints aggregates only; writes nothing.

A tell = an early cue the scouted team gives away -> predicts its hidden setup.
  cue   : the scouted team's own utility cast in the first CUE_MAX_S seconds of the live phase
          (agent | ability | zone | timing bucket). Spawn-side zones are excluded.
  setup : defense -> where the defenders are SETUP_AT_S s after barriers drop: the site (A/B/C/Mid)
          holding >= 3 alive defenders ("stack"), else "spread".
          attack  -> the site they plant on, else "no plant".
  cue strictly precedes setup (CUE_MAX_S < SETUP_AT_S; plants happen later still).
Strength: P(setup | cue) vs P(setup | no cue) within the same team × map × side.
Counter : in cue rounds, the opponent's round-win rate by what the opponent did.
Honesty : learn on each team's older games, test on its newer games (time split per team).

usage: python -m analysis.tells_spike [--teams "Cloud9,Evil Geniuses,G2 Esports"] [--maps 2]
"""
from __future__ import annotations

import argparse

import duckdb

from pipeline.config import DB_PATH

CUE_MAX_S = 25
SETUP_AT_S = 30
MIN_CUE_ROUNDS = 8
MIN_P = 0.60       # P(setup | cue) at least this
MIN_DIFF = 0.25    # and at least this much above P(setup | no cue)
TRAIN_FRAC = 0.7

SQL = f"""
-- site of a point = super region of its nearest callout
CREATE OR REPLACE TEMP TABLE r AS
SELECT r.game_id, r.round_num, r.map, r.live_at, r.plant_at, r.winner_team_id, g.started_at,
       max(CASE WHEN t.side='attacker' THEN t.team_id END) att, max(CASE WHEN t.side='defender' THEN t.team_id END) def
FROM dim_rounds r JOIN dim_games g USING (game_id) JOIN dim_round_teams t USING (game_id, round_num)
JOIN ref_maps m ON m.map = r.map AND m.in_scope
WHERE r.valid AND r.winner_team_id IS NOT NULL AND r.live_at IS NOT NULL
GROUP BY ALL;

-- defenders' positions at live + SETUP_AT_S (last position snapshot at or before that moment)
CREATE OR REPLACE TEMP TABLE snap AS
SELECT r.game_id, r.round_num, s.event_id
FROM r ASOF JOIN (SELECT game_id, round_num, occurred_at, event_id FROM fct_round_state) s
  ON s.game_id = r.game_id AND s.round_num = r.round_num
 AND s.occurred_at <= r.live_at + INTERVAL {SETUP_AT_S} SECOND;

CREATE OR REPLACE TEMP TABLE def_sites AS
WITH p AS (
    SELECT sn.game_id, sn.round_num, p.player_id, p.x, p.y, r.map
    FROM snap sn JOIN raw_positions p ON p.event_id = sn.event_id
    JOIN r ON r.game_id = sn.game_id AND r.round_num = sn.round_num
    WHERE p.team_id = r.def AND p.alive
),
site AS (
    SELECT p.game_id, p.round_num, p.player_id,
           arg_min(k.super_region, (p.x-k.x)^2 + (p.y-k.y)^2) AS site
    FROM p JOIN dim_callouts k ON k.map = p.map GROUP BY ALL
)
SELECT game_id, round_num,
       count(*) AS alive,
       coalesce(max(CASE WHEN n >= 3 AND site IN ('A','B','C','Mid') THEN site END), 'spread') AS def_setup
FROM (SELECT game_id, round_num, site, count(*) OVER (PARTITION BY game_id, round_num, site) n FROM site)
GROUP BY ALL;

CREATE OR REPLACE TEMP TABLE plant AS
SELECT e.game_id, e.round_num,
       arg_min(k.super_region, (e.actor_x-k.x)^2 + (e.actor_y-k.y)^2) AS plant_site
FROM fct_events e JOIN r USING (game_id, round_num) JOIN dim_callouts k ON k.map = r.map
WHERE e.type = 'player-completed-plantBomb' AND e.actor_x IS NOT NULL
GROUP BY ALL;

CREATE OR REPLACE TEMP TABLE rounds AS
SELECT r.*, coalesce(d.def_setup, 'spread') def_setup, d.alive def_alive_at_setup,
       coalesce(pl.plant_site, 'no plant') att_setup
FROM r LEFT JOIN def_sites d USING (game_id, round_num) LEFT JOIN plant pl USING (game_id, round_num);

-- cues: scouted team's own early utility (first cast of that cue per round)
CREATE OR REPLACE TEMP TABLE cues AS
SELECT DISTINCT a.game_id, a.round_num, a.team_id, a.side,
       a.agent || '|' || a.ability || '|' || z.zone || '|' || CASE WHEN a.round_time_s < 10 THEN 'early' ELSE 'mid' END AS cue
FROM fct_ability_casts a JOIN fct_cast_zones z USING (event_id)
WHERE a.phase = 'live' AND a.round_time_s >= 0 AND a.round_time_s < {CUE_MAX_S}
  AND z.zone NOT LIKE 'Attacker %' AND z.zone NOT LIKE 'Defender %' AND a.agent IS NOT NULL;

-- one row per (scouted team, round, side) with its setup, plus the opponent's response and result
CREATE OR REPLACE TEMP TABLE tr AS
SELECT game_id, round_num, map, started_at, def AS team, 'defender' AS side, def_setup AS setup,
       att AS opp, att_setup AS opp_did, (winner_team_id = att) AS opp_won
FROM rounds
UNION ALL
SELECT game_id, round_num, map, started_at, att, 'attacker', att_setup,
       def, def_setup, (winner_team_id = def)
FROM rounds;
"""


def tells(con, where: str) -> list[tuple]:
    """Cue -> setup tells for the rounds selected by `where` (on table tr)."""
    return con.execute(f"""
    WITH base AS (SELECT * FROM tr WHERE {where}),
    tot AS (SELECT team, map, side, count(*) n_all FROM base GROUP BY ALL),
    out_all AS (SELECT team, map, side, setup, count(*) k_all FROM base GROUP BY ALL),
    cr AS (SELECT b.*, c.cue FROM base b JOIN cues c
             ON c.game_id = b.game_id AND c.round_num = b.round_num AND c.team_id = b.team AND c.side = b.side),
    cn AS (SELECT team, map, side, cue, count(*) n_cue FROM cr GROUP BY ALL HAVING count(*) >= {MIN_CUE_ROUNDS}),
    ck AS (SELECT team, map, side, cue, setup, count(*) k_cue FROM cr GROUP BY ALL)
    SELECT ck.team, ck.map, ck.side, ck.cue, ck.setup, cn.n_cue, ck.k_cue,
           ck.k_cue / cn.n_cue AS p_cue,
           (oa.k_all - ck.k_cue) / nullif(t.n_all - cn.n_cue, 0) AS p_nocue,
           t.n_all
    FROM ck JOIN cn USING (team, map, side, cue) JOIN out_all oa USING (team, map, side, setup)
    JOIN tot t USING (team, map, side)
    WHERE ck.setup NOT IN ('spread', 'no plant')
      AND ck.k_cue / cn.n_cue >= {MIN_P}
      AND ck.k_cue / cn.n_cue - coalesce((oa.k_all - ck.k_cue) / nullif(t.n_all - cn.n_cue, 0), 0) >= {MIN_DIFF}
    """).fetchall()


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--teams", default="Cloud9,Evil Geniuses,G2 Esports")
    ap.add_argument("--maps", type=int, default=2)
    a = ap.parse_args(argv)
    con = duckdb.connect(str(DB_PATH), read_only=True)
    con.execute(SQL)

    print("== Setup distribution (all teams)")
    for row in con.execute("SELECT side, setup, n, round(100.0*n/sum(n) OVER (PARTITION BY side),1) FROM "
                           "(SELECT side, setup, count(*) n FROM tr GROUP BY side, setup) ORDER BY side, n DESC").fetchall():
        print("  ", row)

    # time split per team: older TRAIN_FRAC of its games -> learn, newer -> test
    con.execute(f"""CREATE TEMP TABLE split AS
        SELECT team, game_id, percent_rank() OVER (PARTITION BY team ORDER BY started_at, game_id) < {TRAIN_FRAC} AS train
        FROM (SELECT DISTINCT team, game_id, started_at FROM tr)""")
    con.execute("CREATE TEMP TABLE tr2 AS SELECT tr.*, s.train FROM tr JOIN split s USING (team, game_id)")
    con.execute("CREATE OR REPLACE TEMP TABLE tr AS SELECT * FROM tr2")

    # ---------- league-wide: how many tells, and do they hold up on newer games? ----------
    learned = tells(con, "train")
    con.execute("CREATE TEMP TABLE learned (team VARCHAR, map VARCHAR, side VARCHAR, cue VARCHAR, setup VARCHAR, "
                "n_cue BIGINT, k_cue BIGINT, p_cue DOUBLE, p_nocue DOUBLE, n_all BIGINT)")
    con.executemany("INSERT INTO learned VALUES (?,?,?,?,?,?,?,?,?,?)", learned)
    bt = con.execute("""
    WITH test AS (SELECT * FROM tr WHERE NOT train),
    fired AS (  -- test rounds where a learned tell's cue fires
        SELECT t.game_id, t.round_num, t.team, l.cue, l.setup AS predicted, t.setup AS actual, l.p_cue, l.p_nocue
        FROM test t JOIN cues c ON c.game_id=t.game_id AND c.round_num=t.round_num AND c.team_id=t.team AND c.side=t.side
        JOIN learned l ON l.team=t.team AND l.map=t.map AND l.side=t.side AND l.cue=c.cue
    ),
    base AS (   -- baseline: each team's most common setup on that map/side in TRAIN, applied to the same rounds
        SELECT team, map, side, mode(setup) AS base_pred FROM tr WHERE train GROUP BY ALL
    )
    SELECT count(*) AS fired, count(DISTINCT (game_id, round_num, team)) AS rounds_fired,
           avg((predicted = actual)::INT) AS hit_rate,
           avg(p_cue) AS claimed_p,
           avg(p_nocue) AS claimed_p_nocue
    FROM fired
    """).fetchall()[0]
    base_hit = con.execute("""
    WITH test AS (SELECT * FROM tr WHERE NOT train),
    fired AS (SELECT DISTINCT t.game_id, t.round_num, t.team, t.map, t.side, l.setup predicted, t.setup actual
        FROM test t JOIN cues c ON c.game_id=t.game_id AND c.round_num=t.round_num AND c.team_id=t.team AND c.side=t.side
        JOIN learned l ON l.team=t.team AND l.map=t.map AND l.side=t.side AND l.cue=c.cue),
    base AS (SELECT team, map, side, mode(setup) base_pred FROM tr WHERE train GROUP BY ALL),
    rate AS (SELECT f.*, (SELECT avg((t2.setup = f.predicted)::INT) FROM tr t2
                          WHERE NOT t2.train AND t2.team=f.team AND t2.map=f.map AND t2.side=f.side) AS p_pred_any_round
             FROM fired f)
    SELECT avg((r.actual = b.base_pred)::INT) AS baseline_mode_hit,
           avg(r.p_pred_any_round) AS predicted_setup_rate_all_test_rounds
    FROM rate r JOIN base b USING (team, map, side)
    """).fetchall()[0]
    cover = con.execute("""
    SELECT avg(fired::INT) FROM (
      SELECT t.game_id, t.round_num, t.team, bool_or(l.cue IS NOT NULL) fired
      FROM tr t LEFT JOIN cues c ON c.game_id=t.game_id AND c.round_num=t.round_num AND c.team_id=t.team AND c.side=t.side
      LEFT JOIN learned l ON l.team=t.team AND l.map=t.map AND l.side=t.side AND l.cue=c.cue
      WHERE NOT t.train GROUP BY ALL)""").fetchall()[0][0]
    print(f"\n== Backtest (learn on each team's older {int(TRAIN_FRAC*100)}% of games, test on newer)")
    print(f"   tells learned: {len(learned)}  (team×map×side cells: "
          f"{len({(r[0], r[1], r[2]) for r in learned})})")
    print(f"   test rounds where a tell fired: {bt[1]}  (coverage {cover:.1%} of test team-rounds)")
    print(f"   claimed P(setup|cue) on train : {bt[3]:.1%}   (P(setup|no cue) on train: {bt[4]:.1%})")
    print(f"   actual hit rate on test       : {bt[2]:.1%}")
    print(f"   same setup in ALL test rounds : {base_hit[1]:.1%}   (how often that setup happens anyway)")
    print(f"   baseline 'their usual setup'  : {base_hit[0]:.1%}   (accuracy in the same fired rounds)")

    print("\n   breakdown (test rounds where a learned tell fired):")
    for row in con.execute("""
    WITH test AS (SELECT * FROM tr WHERE NOT train),
    fired AS (SELECT t.side, l.n_cue, l.p_cue, (l.setup = t.setup)::INT hit,
                     (SELECT avg((t2.setup = l.setup)::INT) FROM tr t2 WHERE NOT t2.train AND t2.team=t.team
                        AND t2.map=t.map AND t2.side=t.side) base
              FROM test t JOIN cues c ON c.game_id=t.game_id AND c.round_num=t.round_num AND c.team_id=t.team AND c.side=t.side
              JOIN learned l ON l.team=t.team AND l.map=t.map AND l.side=t.side AND l.cue=c.cue)
    SELECT side, CASE WHEN n_cue >= 15 THEN 'n_cue>=15' ELSE 'n_cue 8-14' END bucket, count(*) fired,
           round(100*avg(p_cue),1) claimed, round(100*avg(hit),1) hit, round(100*avg(base),1) base_rate
    FROM fired GROUP BY ALL ORDER BY 1, 2""").fetchall():
        print("    ", row)

    # ---------- examples: top tells for chosen teams (learned on ALL games) ----------
    names = [t.strip() for t in a.teams.split(",")]
    for name in names:
        tid = con.execute("SELECT team_id FROM dim_teams WHERE team_name = ?", [name]).fetchall()
        if not tid:
            print(f"\n(no team {name})"); continue
        tid = tid[0][0]
        top_maps = [m for (m,) in con.execute(
            "SELECT map FROM tr WHERE team=? GROUP BY map ORDER BY count(*) DESC LIMIT ?", [tid, a.maps]).fetchall()]
        for mp in top_maps:
            rows = tells(con, f"team = '{tid}' AND map = '{mp}'")
            rows.sort(key=lambda r: -(r[7] - (r[8] or 0)) * min(r[5], 30))
            print(f"\n== {name} on {mp}: {len(rows)} tells (n_cue >= {MIN_CUE_ROUNDS}, P >= {MIN_P:.0%}, "
                  f"+{MIN_DIFF:.0%} over no-cue)")
            for (team, m, side, cue, setup, n_cue, k_cue, p_cue, p_no, n_all) in rows[:10]:
                agent, ability, zone, timing = cue.split("|")
                what = f"stack {setup}" if side == "defender" else f"plant {setup}"
                # counter: opponent win rate in cue rounds by what the opponent did
                ctr = con.execute("""
                    SELECT opp_did, count(*), avg(opp_won::INT) FROM tr t JOIN cues c
                      ON c.game_id=t.game_id AND c.round_num=t.round_num AND c.team_id=t.team AND c.side=t.side
                    WHERE t.team=? AND t.map=? AND t.side=? AND c.cue=? GROUP BY 1 ORDER BY 2 DESC""",
                                  [tid, mp, side, cue]).fetchall()
                ctr_s = ", ".join(f"{d}: {w:.0%} won (n={n})" for d, n, w in ctr if n >= 3)
                print(f"  [{side[:3]}] {agent} {ability} from {zone} ({timing}) -> {what}: "
                      f"{k_cue}/{n_cue} = {p_cue:.0%} vs {p_no or 0:.0%} without (n_side={n_all})")
                print(f"         opponent in those rounds -> {ctr_s or 'too few'}")
    con.close()


if __name__ == "__main__":
    main()
