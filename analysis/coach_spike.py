"""Step 0 spike for the "Coach Questions" tabs. Prints aggregates only; writes nothing.

For a few teams × their 2 most-played maps, computes one headline number per question with n,
the league baseline, and the gap/ratio, then the feasibility checks (positions, recon, timeouts).

usage: python -m analysis.coach_spike [--teams "Cloud9,Evil Geniuses,Cloud9 GC"]
"""
from __future__ import annotations

import argparse

import duckdb

from analysis.tells_spike import SQL as TELLS_SQL, tells
from pipeline.config import DB_PATH

STALE_S = 5          # positions older than this at a checkpoint are excluded
ECO, FULL = 10000, 20000   # team loadout buckets (eco < 10k <= half < 20k <= full)
RECON = ("recon-bolt", "owl-drone", "haunt", "prowler")
THROW_CM = 2000      # assumed horizontal reach of a recon cast (20 m); no landing point in the data

BASE = f"""
CREATE OR REPLACE TEMP TABLE rr AS
SELECT r.game_id, r.round_num, r.map, r.live_at, r.plant_at, r.won_at, r.winner_team_id, r.win_type, g.started_at,
       max(CASE WHEN t.side='attacker' THEN t.team_id END) att, max(CASE WHEN t.side='defender' THEN t.team_id END) def,
       max(CASE WHEN t.side='attacker' THEN t.team_loadout END) att_load, max(CASE WHEN t.side='defender' THEN t.team_loadout END) def_load
FROM dim_rounds r JOIN dim_games g USING (game_id) JOIN dim_round_teams t USING (game_id, round_num)
JOIN ref_maps m ON m.map = r.map AND m.in_scope
WHERE r.valid AND r.winner_team_id IS NOT NULL AND r.live_at IS NOT NULL
GROUP BY ALL;

-- team-round: side, result, buy type, previous results
CREATE OR REPLACE TEMP TABLE trr AS
WITH x AS (
  SELECT game_id, round_num, map, att AS team, def AS opp, 'attacker' side, att_load AS load, winner_team_id = att AS won, plant_at, live_at, won_at FROM rr
  UNION ALL
  SELECT game_id, round_num, map, def, att, 'defender', def_load, winner_team_id = def, plant_at, live_at, won_at FROM rr)
SELECT *,
  CASE WHEN round_num IN (1, 13) THEN 'pistol' WHEN load < {ECO} THEN 'eco' WHEN load < {FULL} THEN 'half' ELSE 'full' END AS buy,
  lag(won, 1) OVER w AS prev1, lag(won, 2) OVER w AS prev2
FROM x WINDOW w AS (PARTITION BY game_id, team ORDER BY round_num);

-- first contact and first kill per round
CREATE OR REPLACE TEMP TABLE fc AS
SELECT game_id, round_num, min(round_time_s) AS t_contact FROM fct_damage
WHERE type = 'player-damaged-player' AND attacker_team_id <> victim_team_id AND round_time_s >= 0 GROUP BY ALL;
CREATE OR REPLACE TEMP TABLE fk AS
SELECT game_id, round_num, arg_min(killer_team_id, occurred_at) k_team, arg_min(killer_id, occurred_at) k_id,
       arg_min(victim_id, occurred_at) v_id, arg_min(victim_team_id, occurred_at) v_team, min(occurred_at) t_fk
FROM fct_kills WHERE type = 'player-killed-player' AND round_time_s >= 0 GROUP BY ALL;

-- plant site + plant spot (zone)
CREATE OR REPLACE TEMP TABLE pl AS
SELECT e.game_id, e.round_num, arg_min(k.super_region, (e.actor_x-k.x)^2+(e.actor_y-k.y)^2) AS site,
       arg_min(k.zone, (e.actor_x-k.x)^2+(e.actor_y-k.y)^2) AS spot, any_value(e.round_time_s) t_plant
FROM fct_events e JOIN rr USING (game_id, round_num) JOIN dim_callouts k ON k.map = rr.map
WHERE e.type = 'player-completed-plantBomb' AND e.actor_x IS NOT NULL GROUP BY ALL;

-- distinct position snapshot times per round (for checkpoint ASOF joins)
CREATE OR REPLACE TEMP TABLE snaps AS SELECT game_id, round_num, occurred_at, max(event_id) AS event_id FROM raw_positions GROUP BY ALL;
"""


def checkpoint(con, name: str, t_expr: str):
    """Players' site (super region) at a checkpoint, with staleness; one row per (round, player)."""
    con.execute(f"""
    CREATE OR REPLACE TEMP TABLE {name} AS
    WITH cp AS (SELECT game_id, round_num, map, {t_expr} AS t FROM rr),
    s AS (SELECT cp.*, sn.event_id, date_diff('millisecond', sn.occurred_at, cp.t) / 1000.0 AS stale
          FROM cp ASOF JOIN snaps sn ON sn.game_id = cp.game_id AND sn.round_num = cp.round_num AND sn.occurred_at <= cp.t
          WHERE cp.t IS NOT NULL)
    SELECT s.game_id, s.round_num, s.stale, p.player_id, p.team_id, p.alive,
           arg_min(k.super_region, (p.x-k.x)^2+(p.y-k.y)^2) AS site, arg_min(k.zone, (p.x-k.x)^2+(p.y-k.y)^2) AS zone
    FROM s JOIN raw_positions p ON p.event_id = s.event_id JOIN dim_callouts k ON k.map = s.map
    GROUP BY ALL""")


def q(con, sql, params=()):
    return con.execute(sql, list(params)).fetchall()


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--teams", default="Cloud9,Evil Geniuses,Cloud9 GC")
    a = ap.parse_args(argv)
    con = duckdb.connect(str(DB_PATH), read_only=True)
    con.execute(BASE)
    con.execute(TELLS_SQL)
    for nm, t in (("cp10", "live_at + INTERVAL 10 SECOND"), ("cp20", "live_at + INTERVAL 20 SECOND"),
                  ("cp30", "live_at + INTERVAL 30 SECOND"), ("cp45", "live_at + INTERVAL 45 SECOND"),
                  ("cpp10", "plant_at + INTERVAL 10 SECOND")):
        checkpoint(con, nm, t)

    # ---------------- feasibility ----------------
    print("== Feasibility")
    for nm in ("cp20", "cp30", "cp45"):
        tot, fresh = q(con, f"SELECT count(DISTINCT (game_id, round_num)), count(DISTINCT (game_id, round_num)) FILTER (WHERE stale <= {STALE_S}) FROM {nm}")[0]
        print(f"   {nm}: rounds with a snapshot {tot}, usable (<= {STALE_S}s stale) {fresh} ({fresh/tot:.0%})")
    to = q(con, """SELECT count(*), count(DISTINCT game_id) FROM raw_events WHERE type='freezetime-started-timeout'""")[0]
    print(f"   timeouts: {to[0]} events in {to[1]} games (actor = {q(con, "SELECT any_value(actor_type) FROM raw_events WHERE type='freezetime-started-timeout'")[0][0]})")
    rv = q(con, "SELECT count(*) FILTER (WHERE quality='ok'), count(*) FROM fct_ability_casts WHERE ability IN ('recon-bolt','owl-drone','haunt','prowler') AND side='defender' AND phase='live'")[0]
    print(f"   defensive recon casts (live): {rv[1]}, with supplement aim 'ok': {rv[0]}")

    # empty-scan sensitivity (league-wide): projected point = cast pos + horizontal aim * THROW_CM
    con.execute(f"""
    CREATE OR REPLACE TEMP TABLE scan AS
    WITH c AS (
      SELECT a.event_id, a.game_id, a.round_num, a.team_id, a.occurred_at, g.map,
             a.x + a.view_x / nullif(sqrt(a.view_x^2 + a.view_y^2), 0) * {THROW_CM} AS px,
             a.y + a.view_y / nullif(sqrt(a.view_x^2 + a.view_y^2), 0) * {THROW_CM} AS py
      FROM fct_ability_casts a JOIN dim_games g USING (game_id)
      WHERE a.ability IN {RECON} AND a.side = 'defender' AND a.phase = 'live' AND a.quality = 'ok' AND a.view_x IS NOT NULL),
    site AS (SELECT c.event_id, arg_min(k.super_region, (c.px-k.x)^2+(c.py-k.y)^2) AS scan_site FROM c JOIN dim_callouts k ON k.map=c.map GROUP BY 1),
    enemy AS (  -- nearest alive attacker to the projected point, at the cast moment (exact snapshot on the cast event)
      SELECT c.event_id, min(sqrt((p.x-c.px)^2 + (p.y-c.py)^2)) AS d_enemy
      FROM c JOIN raw_positions p ON p.event_id = c.event_id AND p.team_id <> c.team_id AND p.alive GROUP BY 1),
    later AS (SELECT c.event_id, sn.event_id AS ev10, date_diff('millisecond', sn.occurred_at, c.occurred_at + INTERVAL 10 SECOND)/1000.0 AS stale10
              FROM c ASOF JOIN snaps sn ON sn.game_id=c.game_id AND sn.round_num=c.round_num AND sn.occurred_at <= c.occurred_at + INTERVAL 10 SECOND),
    def_now AS (SELECT c.event_id, count(*) FILTER (WHERE s.site = st.scan_site) n_now
                FROM c JOIN site st USING (event_id) JOIN raw_positions p ON p.event_id = c.event_id AND p.team_id = c.team_id AND p.alive
                CROSS JOIN LATERAL (SELECT arg_min(k.super_region, (p.x-k.x)^2+(p.y-k.y)^2) site FROM dim_callouts k WHERE k.map=c.map) s GROUP BY 1),
    def_10 AS (SELECT c.event_id, count(*) FILTER (WHERE s.site = st.scan_site) n_10
                FROM c JOIN site st USING (event_id) JOIN later l USING (event_id) JOIN raw_positions p ON p.event_id = l.ev10 AND p.team_id = c.team_id AND p.alive
                CROSS JOIN LATERAL (SELECT arg_min(k.super_region, (p.x-k.x)^2+(p.y-k.y)^2) site FROM dim_callouts k WHERE k.map=c.map) s GROUP BY 1)
    SELECT c.*, st.scan_site, e.d_enemy, l.stale10, coalesce(n.n_now,0) n_now, coalesce(t.n_10,0) n_10
    FROM c JOIN site st USING (event_id) LEFT JOIN enemy e USING (event_id) LEFT JOIN later l USING (event_id)
    LEFT JOIN def_now n USING (event_id) LEFT JOIN def_10 t USING (event_id)""")
    print(f"   empty-scan sensitivity (throw {THROW_CM/100:.0f} m assumed; defender on scanned site leaves within 10 s; snapshots <= {STALE_S}s stale):")
    for R in (1000, 1500, 2000):
        r = q(con, f"""SELECT count(*) FILTER (WHERE d_enemy > {R}) n_e, avg((n_10 < n_now)::INT) FILTER (WHERE d_enemy > {R}),
                              count(*) FILTER (WHERE d_enemy <= {R}) n_f, avg((n_10 < n_now)::INT) FILTER (WHERE d_enemy <= {R})
                       FROM scan WHERE n_now > 0 AND stale10 <= {STALE_S}""")[0]
        print(f"     R={R/100:.0f} m: empty {r[0]} scans -> leave {r[1]:.0%}   |  found someone {r[2]} -> leave {r[3]:.0%}")

    # ---------------- per team × map ----------------
    names = [t.strip() for t in a.teams.split(",")]
    for name in names:
        tid = q(con, "SELECT team_id FROM dim_teams WHERE team_name = ?", [name])
        if not tid:
            print(f"\n(no team {name})"); continue
        tid = tid[0][0]
        maps = [m for (m,) in q(con, "SELECT map FROM trr WHERE team=? GROUP BY map ORDER BY count(*) DESC LIMIT 2", [tid])]
        for mp in maps:
            print(f"\n== {name} on {mp}")
            rows: list[tuple] = []

            def add(metric, n, val, base, fmt="pct"):
                f = (lambda v: "–" if v is None else f"{v:.0%}") if fmt == "pct" else (lambda v: "–" if v is None else f"{v:.1f}")
                gap = None if val is None or base is None else (val - base)
                rows.append((metric, n, f(val), f(base), "–" if gap is None else (f"{gap:+.0%}" if fmt == "pct" else f"{gap:+.1f}")))

            T, M = tid, mp
            # A1 best attack cue -> plant site (tells, all games)
            tl = [r for r in tells(con, f"team = '{T}' AND map = '{M}' AND side = 'attacker'")]
            tl.sort(key=lambda r: -(r[7] - (r[8] or 0)) * min(r[5], 30))
            if tl:
                t0 = tl[0]
                add(f"A1 cue→site: {t0[3].split('|')[1]} @ {t0[3].split('|')[2]} → plant {t0[4]}", t0[5], t0[7], t0[8])
            else:
                add("A1 cue→site: no cue with n≥8", 0, None, None)
            # A2 pace: rush (first contact < 20 s) share; median plant time
            r = q(con, """SELECT count(*), avg((fc.t_contact < 20)::INT) FROM trr JOIN fc USING (game_id, round_num)
                          WHERE team=? AND map=? AND side='attacker'""", [T, M])[0]
            b = q(con, """SELECT avg((fc.t_contact < 20)::INT) FROM trr JOIN fc USING (game_id, round_num) WHERE map=? AND side='attacker'""", [M])[0][0]
            add("A2 rush on attack (first contact < 20 s)", r[0], r[1], b)
            r = q(con, "SELECT count(*), median(t_plant) FROM trr JOIN pl USING (game_id, round_num) WHERE team=? AND map=? AND side='attacker'", [T, M])[0]
            b = q(con, "SELECT median(t_plant) FROM trr JOIN pl USING (game_id, round_num) WHERE map=? AND side='attacker'", [M])[0][0]
            add("A2 median plant time (s)", r[0], r[1], b, fmt="num")
            # A3 site preference by round type: top site share per buy
            for buy in ("pistol", "eco", "full"):
                r = q(con, """WITH x AS (SELECT site, count(*) n FROM trr JOIN pl USING (game_id, round_num)
                                         WHERE team=? AND map=? AND side='attacker' AND buy=? GROUP BY site)
                              SELECT sum(n), max(n)/sum(n), arg_max(site, n) FROM x""", [T, M, buy])[0]
                add(f"A3 {buy}: plants on top site ({r[2]})", r[0] or 0, r[1], None)
            r = q(con, """WITH x AS (SELECT site, count(*) n FROM trr JOIN pl USING (game_id, round_num)
                                     WHERE team=? AND map=? AND side='attacker' AND prev1 = false AND prev2 = false GROUP BY site)
                          SELECT sum(n), max(n)/sum(n), arg_max(site, n) FROM x""", [T, M])[0]
            add(f"E3 after 2 losses: plants on top site ({r[2]})", r[0] or 0, r[1], None)
            # A4 fakes: >=2 own casts from one site region in first 30 s, then plant elsewhere
            fake_sql = """
              WITH u AS (SELECT a.game_id, a.round_num, a.team_id, z.zone, k.super_region site
                         FROM fct_ability_casts a JOIN fct_cast_zones z USING (event_id) JOIN dim_games g USING (game_id)
                         JOIN dim_callouts k ON k.map = g.map AND k.zone = z.zone
                         WHERE a.side='attacker' AND a.phase='live' AND a.round_time_s BETWEEN 0 AND 30 AND k.super_region IN ('A','B','C')),
              conc AS (SELECT game_id, round_num, team_id, arg_max(site, n) site, max(n) n FROM
                         (SELECT game_id, round_num, team_id, site, count(*) n FROM u GROUP BY ALL) GROUP BY ALL HAVING max(n) >= 2)
              SELECT count(*), avg((pl.site <> conc.site)::INT) FROM conc JOIN pl USING (game_id, round_num)
              JOIN trr t ON t.game_id=conc.game_id AND t.round_num=conc.round_num AND t.team=conc.team_id AND t.side='attacker'
              WHERE {w}"""
            r = q(con, fake_sql.format(w="t.team=? AND t.map=?"), [T, M])[0]
            b = q(con, fake_sql.format(w="t.map=?"), [M])[0][1]
            add("A4 fake: early util on one site, plant other", r[0], r[1], b)
            # A5 lurk at 30 s: one attacker alone in a region away from >=3 teammates
            lurk_sql = f"""
              WITH s AS (SELECT c.*, t.team, t.map FROM cp30 c JOIN trr t ON t.game_id=c.game_id AND t.round_num=c.round_num
                         AND t.team=c.team_id AND t.side='attacker' WHERE c.alive AND c.stale <= {STALE_S}),
              g AS (SELECT game_id, round_num, team, map, site, count(*) n FROM s GROUP BY ALL),
              rnd AS (SELECT game_id, round_num, team, map, max(n) mx, count(*) FILTER (WHERE n = 1) singles, sum(n) alive FROM g GROUP BY ALL)
              SELECT count(*), avg((mx >= 3 AND singles >= 1)::INT) FROM rnd WHERE alive >= 4 AND {{w}}"""
            r = q(con, lurk_sql.format(w="team=? AND map=?"), [T, M])[0]
            b = q(con, lurk_sql.format(w="map=?"), [M])[0][1]
            add("A5 lurk at 30 s (1 alone, ≥3 together)", r[0], r[1], b)
            # A6 entry: team wins first duel on attack; trade within 3 s when they lose it
            r = q(con, """SELECT count(*), avg((fk.k_team = t.team)::INT) FROM trr t JOIN fk USING (game_id, round_num)
                          WHERE t.team=? AND t.map=? AND t.side='attacker'""", [T, M])[0]
            b = q(con, "SELECT avg((fk.k_team = t.team)::INT) FROM trr t JOIN fk USING (game_id, round_num) WHERE t.map=? AND t.side='attacker'", [M])[0][0]
            add("A6 first duel won on attack", r[0], r[1], b)
            trade_sql = """
              SELECT count(*), avg(traded::INT) FROM (
                SELECT t.game_id, t.round_num, EXISTS (SELECT 1 FROM fct_kills k WHERE k.game_id=t.game_id AND k.round_num=t.round_num
                       AND k.victim_id = fk.k_id AND k.killer_team_id = t.team AND k.occurred_at <= fk.t_fk + INTERVAL 3 SECOND AND k.occurred_at > fk.t_fk) traded
                FROM trr t JOIN fk USING (game_id, round_num) WHERE fk.v_team = t.team AND {w})"""
            r = q(con, trade_sql.format(w="t.team=? AND t.map=?"), [T, M])[0]
            b = q(con, trade_sql.format(w="t.map=?"), [M])[0][1]
            add("A6 first death traded within 3 s", r[0], r[1], b)
            # D1 stack at 30 s: most common defender setup
            setup_sql = f"""
              WITH s AS (SELECT c.*, t.team FROM cp30 c JOIN trr t ON t.game_id=c.game_id AND t.round_num=c.round_num
                         AND t.team=c.team_id AND t.side='defender' JOIN rr ON rr.game_id=c.game_id AND rr.round_num=c.round_num
                         WHERE c.alive AND c.stale <= {STALE_S} AND rr.map=?),
              per AS (SELECT game_id, round_num, team, string_agg(site || n::VARCHAR, ' ' ORDER BY site) setup FROM
                       (SELECT game_id, round_num, team, site, count(*) n FROM s WHERE site IN ('A','B','C','Mid') GROUP BY ALL) GROUP BY ALL)
              SELECT count(*), max(k)/count(*), arg_max(setup, k) FROM (SELECT *, count(*) OVER (PARTITION BY setup) k FROM per WHERE {{w}})"""
            r = q(con, setup_sql.format(w="team=?"), [M, T])[0]
            add(f"D1 top setup at 30 s: {r[2]}", r[0], r[1], None)
            # D2 rotation: a defender's site differs between 20 s and 45 s (both fresh)
            rot_sql = f"""
              WITH a AS (SELECT c.game_id, c.round_num, c.player_id, c.site s20 FROM cp20 c WHERE c.alive AND c.stale <= {STALE_S}),
              b AS (SELECT c.game_id, c.round_num, c.player_id, c.site s45 FROM cp45 c WHERE c.alive AND c.stale <= {STALE_S}),
              j AS (SELECT t.game_id, t.round_num, t.team, t.map, bool_or(a.s20 IN ('A','B','C') AND b.s45 IN ('A','B','C') AND a.s20 <> b.s45) rot
                    FROM a JOIN b USING (game_id, round_num, player_id)
                    JOIN cp20 c ON c.game_id=a.game_id AND c.round_num=a.round_num AND c.player_id=a.player_id
                    JOIN trr t ON t.game_id=a.game_id AND t.round_num=a.round_num AND t.team=c.team_id AND t.side='defender' GROUP BY ALL)
              SELECT count(*), avg(rot::INT) FROM j WHERE {{w}}"""
            r = q(con, rot_sql.format(w="team=? AND map=?"), [T, M])[0]
            b = q(con, rot_sql.format(w="map=?"), [M])[0][1]
            add("D2 rounds with a site-to-site rotation (20→45 s)", r[0], r[1], b)
            # D3 empty scan -> leave (team)
            r = q(con, f"""SELECT count(*) FILTER (WHERE d_enemy > 1500), avg((n_10 < n_now)::INT) FILTER (WHERE d_enemy > 1500),
                                  avg((n_10 < n_now)::INT) FILTER (WHERE d_enemy <= 1500)
                           FROM scan JOIN rr USING (game_id, round_num) WHERE team_id=? AND rr.map=? AND n_now > 0 AND stale10 <= {STALE_S}""", [T, M])[0]
            add("D3 empty scan → a defender leaves within 10 s (vs found)", r[0], r[1], r[2])
            # D4 early aggression: a defender in attacker-side region at 20 s
            agg_sql = f"""
              SELECT count(*), avg(push::INT) FROM (
                SELECT c.game_id, c.round_num, t.team, t.map, bool_or(c.site = 'Attacker Side' AND c.alive) push
                FROM cp20 c JOIN trr t ON t.game_id=c.game_id AND t.round_num=c.round_num AND t.team=c.team_id AND t.side='defender'
                WHERE c.stale <= {STALE_S} GROUP BY ALL) WHERE {{w}}"""
            r = q(con, agg_sql.format(w="team=? AND map=?"), [T, M])[0]
            b = q(con, agg_sql.format(w="map=?"), [M])[0][1]
            add("D4 defender pushed into attacker side by 20 s", r[0], r[1], b)
            # D5 retake: defense win when attackers planted
            r = q(con, "SELECT count(*), avg(won::INT) FROM trr WHERE team=? AND map=? AND side='defender' AND plant_at IS NOT NULL", [T, M])[0]
            b = q(con, "SELECT avg(won::INT) FROM trr WHERE map=? AND side='defender' AND plant_at IS NOT NULL", [M])[0][0]
            add("D5 retake win (after enemy plant)", r[0], r[1], b)
            # E1 after pistol loss: full/half buy in the next round
            r = q(con, """SELECT count(*), avg((buy IN ('half','full'))::INT) FROM trr WHERE team=? AND map=? AND round_num IN (2, 14) AND prev1 = false""", [T, M])[0]
            b = q(con, "SELECT avg((buy IN ('half','full'))::INT) FROM trr WHERE map=? AND round_num IN (2, 14) AND prev1 = false", [M])[0][0]
            add("E1 force/half-buys after losing pistol", r[0], r[1], b)
            # E4 saving: lost attack rounds where >=2 attackers were alive at round end (positions at won_at)
            # (skipped: needs a round-end snapshot; reported as feasibility)
            # E5 timeouts: per game
            # the feed does not record WHICH team called a timeout (teams: []), so only "timeouts in their games"
            r = q(con, """SELECT count(DISTINCT t.game_id), count(e.event_id) FROM (SELECT DISTINCT game_id FROM trr WHERE team=? AND map=?) t
                          LEFT JOIN raw_events e ON e.game_id = t.game_id AND e.type='freezetime-started-timeout'""", [T, M])[0]
            add("E5 timeouts in their games, either team (per game)", r[0], (r[1] / r[0]) if r[0] else None, None, fmt="num")
            # P1 top plant spot
            r = q(con, """WITH x AS (SELECT spot, count(*) n FROM trr JOIN pl USING (game_id, round_num) WHERE team=? AND map=? AND side='attacker' GROUP BY spot)
                          SELECT sum(n), max(n)/sum(n), arg_max(spot, n) FROM x""", [T, M])[0]
            add(f"P1 top plant spot: {r[2]}", r[0] or 0, r[1], None)
            # P4 post-plant win on attack
            r = q(con, "SELECT count(*), avg(won::INT) FROM trr WHERE team=? AND map=? AND side='attacker' AND plant_at IS NOT NULL", [T, M])[0]
            b = q(con, "SELECT avg(won::INT) FROM trr WHERE map=? AND side='attacker' AND plant_at IS NOT NULL", [M])[0][0]
            add("P3 post-plant round win on attack", r[0], r[1], b)
            # P4 clutch: rounds where the team is down to 1 alive vs >=1 enemies (from round state)
            # NB: precedence fixed below
            r = q(con, """SELECT count(*), avg(won::INT) FROM (
                SELECT t.game_id, t.round_num, any_value(t.won) won FROM fct_round_state s JOIN trr t USING (game_id, round_num)
                WHERE ((t.side='attacker' AND s.att_alive=1 AND s.att_alive<s.def_alive+1 AND s.def_alive>=1)
                    OR (t.side='defender' AND s.def_alive=1 AND s.att_alive>=1)) AND t.team=? AND t.map=? GROUP BY ALL)""", [T, M])[0]
            b = q(con, """SELECT avg(won::INT) FROM (
                SELECT t.game_id, t.round_num, t.team, any_value(t.won) won FROM fct_round_state s JOIN trr t USING (game_id, round_num)
                WHERE ((t.side='attacker' AND s.att_alive=1 AND s.def_alive>=1) OR (t.side='defender' AND s.def_alive=1 AND s.att_alive>=1))
                  AND t.map=? GROUP BY ALL)""", [M])[0][0]
            add("P4 clutch: reached 1vX, won", r[0], r[1], b)
            # PL1 star dependency: player whose first-death costs the most
            r = q(con, """WITH x AS (SELECT fk.v_id p, count(*) n, avg(t.won::INT) w FROM trr t JOIN fk USING (game_id, round_num)
                                     WHERE t.team=? AND t.map=? AND fk.v_team=t.team GROUP BY 1 HAVING count(*) >= 8),
                               base AS (SELECT avg(won::INT) b FROM trr WHERE team=? AND map=?)
                          SELECT (SELECT any_value(player_name) FROM dim_round_players WHERE player_id = x.p), n, w, base.b
                          FROM x, base ORDER BY w LIMIT 1""", [T, M, T, M])
            if r:
                add(f"PL1 when {r[0][0]} dies first, team wins", r[0][1], r[0][2], r[0][3])
            r = q(con, """WITH x AS (SELECT fk.k_id p, count(*) n FROM trr t JOIN fk USING (game_id, round_num)
                                     WHERE t.team=? AND t.map=? AND fk.k_team=t.team GROUP BY 1),
                               tot AS (SELECT count(*) total FROM trr t JOIN fk USING (game_id, round_num) WHERE t.team=? AND t.map=? AND fk.k_team=t.team)
                          SELECT (SELECT any_value(player_name) FROM dim_round_players WHERE player_id = x.p), x.n, x.n / tot.total FROM x, tot ORDER BY x.n DESC LIMIT 1""",
                  [T, M, T, M])
            if r:
                add(f"PL2 opening kills taken by {r[0][0]}", r[0][1], r[0][2], 0.2)

            w = max(len(x[0]) for x in rows)
            print(f"   {'metric':<{w}}  {'n':>4}  {'value':>6}  {'league':>6}  {'gap':>6}")
            for m_, n_, v_, b_, g_ in rows:
                flag = "" if (n_ or 0) >= 15 else ("  (thin)" if (n_ or 0) >= 8 else "  (too few)")
                print(f"   {m_:<{w}}  {n_:>4}  {v_:>6}  {b_:>6}  {g_:>6}{flag}")
    con.close()


if __name__ == "__main__":
    main()
