"""Do the "Coach Questions" habits hold on newer matches? Prints aggregates only; writes nothing.

Each metric is one number per team-round. Per team, older TRAIN_FRAC of games = train, newer = test.
gap = team mean - mean of the OTHER teams on the same map and in the same split (so league-wide drift cancels).
Cells (team x map, or team x map x site) need >= MIN_TRAIN / MIN_TEST rounds and >= 3 / 2 games.

slope : test gap regressed on train gap (weighted by test rounds). 1 = fully repeats, 0 = noise.
        It is also the shrink factor to apply to a displayed gap. 95% CI: bootstrap over teams.
claims: train cells with |z| >= 2 (SE clustered by game): share whose test gap has the same sign, and
        the share of the claimed gap that is still there on test.

PASS RULE (fixed before looking at results): slope CI lower bound > 0, slope >= 0.3,
        >= 20 claims, and >= 70% of claims keep their direction.

CONTROL runs the same test on the shipped utility habits. 'pooled' rows were added after seeing the per-map
results, so they are exploratory: the pass rule is printed for them but does not clear them to ship.

usage: python -m analysis.coach_backtest
"""
from __future__ import annotations

import duckdb
import numpy as np

from analysis.coach_spike import BASE, STALE_S, checkpoint
from pipeline.config import DB_PATH

TRAIN_FRAC = 0.7
MIN_TRAIN, MIN_TEST = 20, 10
MIN_SLOPE, MIN_CLAIMS, MIN_SAME = 0.3, 20, 0.70
BOOT = 2000

ATT = "t.side = 'attacker'"
J = "USING (game_id, round_num)"
# name -> SQL giving (game_id, team, map, sub, y); `sub` splits a cell further (site), else ''
METRICS = {
    "A2 rush (first contact < 20 s)": f"SELECT t.game_id, team, map, '' sub, (t_contact < 20)::DOUBLE y FROM trr t JOIN fc {J} WHERE {ATT}",
    "A2 plant time (s)": f"SELECT t.game_id, team, map, '' sub, t_plant::DOUBLE y FROM trr t JOIN pl {J} WHERE {ATT}",
    "A3 site share, full buys": f"""SELECT t.game_id, team, t.map, s.site sub, (pl.site = s.site)::DOUBLE y FROM trr t JOIN pl {J}
        JOIN (SELECT DISTINCT rr.map, pl.site FROM pl JOIN rr {J} WHERE pl.site IN ('A','B','C')) s ON s.map = t.map
        WHERE {ATT} AND buy = 'full'""",
    "A4 fake": f"""WITH u AS (SELECT a.game_id, a.round_num, a.team_id, k.super_region site, count(*) n
          FROM fct_ability_casts a JOIN fct_cast_zones z USING (event_id) JOIN dim_games g ON g.game_id = a.game_id
          JOIN dim_callouts k ON k.map = g.map AND k.zone = z.zone
          WHERE a.side='attacker' AND a.phase='live' AND a.round_time_s BETWEEN 0 AND 30 AND k.super_region IN ('A','B','C') GROUP BY ALL),
        c AS (SELECT game_id, round_num, team_id, first(site ORDER BY n DESC, site) site FROM u GROUP BY ALL HAVING max(n) >= 2)
        SELECT t.game_id, team, map, '' sub, (pl.site <> c.site)::DOUBLE y FROM trr t JOIN pl {J}
        JOIN c ON c.game_id=t.game_id AND c.round_num=t.round_num AND c.team_id=t.team WHERE {ATT}""",
    "A5 lurk at 30 s": f"""WITH g AS (SELECT game_id, round_num, team_id, site, count(*) n FROM cp30 WHERE alive AND stale <= {STALE_S} GROUP BY ALL),
        r AS (SELECT game_id, round_num, team_id, max(n) mx, count(*) FILTER (WHERE n = 1) ones, sum(n) alive FROM g GROUP BY ALL)
        SELECT t.game_id, team, map, '' sub, (mx >= 3 AND ones >= 1)::DOUBLE y FROM trr t
        JOIN r ON r.game_id=t.game_id AND r.round_num=t.round_num AND r.team_id=t.team WHERE {ATT} AND alive >= 4""",
    "A6 first duel won on attack": f"SELECT t.game_id, team, map, '' sub, (k_team = team)::DOUBLE y FROM trr t JOIN fk {J} WHERE {ATT}",
    "A6 first death traded < 3 s": f"""SELECT t.game_id, team, map, '' sub, (EXISTS (SELECT 1 FROM fct_kills k WHERE k.game_id=t.game_id
        AND k.round_num=t.round_num AND k.victim_id=fk.k_id AND k.killer_team_id=t.team AND k.occurred_at > fk.t_fk
        AND k.occurred_at <= fk.t_fk + INTERVAL 3 SECOND))::DOUBLE y FROM trr t JOIN fk {J} WHERE fk.v_team = t.team""",
    "D2 rotation 20->45 s": f"""SELECT t.game_id, team, map, '' sub, (bool_or(a.site <> b.site AND a.site IN ('A','B','C') AND b.site IN ('A','B','C')))::DOUBLE y
        FROM trr t JOIN cp20 a ON a.game_id=t.game_id AND a.round_num=t.round_num AND a.team_id=t.team
        JOIN cp45 b ON b.game_id=a.game_id AND b.round_num=a.round_num AND b.player_id=a.player_id
        WHERE t.side='defender' AND a.alive AND b.alive AND a.stale <= {STALE_S} AND b.stale <= {STALE_S}
        GROUP BY t.game_id, t.round_num, team, map""",
    "D5 retake win": "SELECT game_id, team, map, '' sub, won::DOUBLE y FROM trr t WHERE side='defender' AND plant_at IS NOT NULL",
    "P3 post-plant win": f"SELECT game_id, team, map, '' sub, won::DOUBLE y FROM trr t WHERE {ATT} AND plant_at IS NOT NULL",
}

# Positive control: the utility habits the app already ships (same denominator: rounds with that agent).
# Combos are chosen from train rows only, so the test half cannot influence which cells are tested.
CONTROL = """WITH combo AS (SELECT r.map, r.side, r.agent, r.ability, r.zone FROM fct_round_ability r
          JOIN split s ON s.team = r.team_id AND s.game_id = r.game_id
          WHERE s.train AND r.zone NOT LIKE 'Attacker %' AND r.zone NOT LIKE 'Defender %' AND r.zone <> 'Unknown'
          GROUP BY ALL HAVING count(*) >= 50)
    SELECT p.game_id, p.team_id team, p.map, c.side || '|' || c.ability || '|' || c.zone sub, (r.casts IS NOT NULL)::DOUBLE y
    FROM fct_team_round_agents p JOIN combo c ON c.map=p.map AND c.side=p.side AND c.agent=p.agent
    LEFT JOIN fct_round_ability r ON r.team_id=p.team_id AND r.game_id=p.game_id AND r.round_num=p.round_num
      AND r.side=c.side AND r.ability=c.ability AND r.zone=c.zone"""


def pooled(sql: str) -> str:
    """Exploratory: one cell per team over all maps, after removing each map's league mean.
    The mean is taken per map AND per train/test half, so test rows never shift train gaps."""
    return f"""SELECT m.game_id, m.team, 'all' map, '' sub, m.y - avg(m.y) OVER (PARTITION BY m.map, s.train) y
        FROM ({sql}) m JOIN split s ON s.team = m.team AND s.game_id = m.game_id"""


def cells(con, sql: str) -> dict[str, np.ndarray]:
    """One row per eligible cell: team, train/test gap, test n, train SE (clustered by game)."""
    return con.execute(f"""
    WITH y AS (SELECT m.*, s.train FROM ({sql}) m JOIN split s ON s.team = m.team AND s.game_id = m.game_id
               WHERE m.y IS NOT NULL),
    g AS (SELECT team, map, sub, train, game_id, count(*) n, sum(y) s FROM y GROUP BY ALL),
    c AS (SELECT team, map, sub, train, sum(n) n, sum(s) s, count(*) games FROM g GROUP BY ALL),
    e AS (SELECT team, map, sub, train, sqrt(any_value(c.games) / nullif(any_value(c.games) - 1, 0)
                 * sum((g.s - g.n * c.s / c.n)^2)) / any_value(c.n) se
          FROM g JOIN c USING (team, map, sub, train) GROUP BY ALL),
    l AS (SELECT map, sub, train, sum(n) ln, sum(s) ls FROM c GROUP BY ALL),
    d AS (SELECT c.*, e.se, c.s / c.n - (ls - c.s) / nullif(ln - c.n, 0) gap FROM c JOIN l USING (map, sub, train) JOIN e USING (team, map, sub, train))
    SELECT a.team, a.gap g_train, b.gap g_test, b.n::DOUBLE n_test, a.se
    FROM d a JOIN d b USING (team, map, sub) WHERE a.train AND NOT b.train
      AND a.n >= {MIN_TRAIN} AND b.n >= {MIN_TEST} AND a.games >= 3 AND b.games >= 2
      AND a.gap IS NOT NULL AND b.gap IS NOT NULL ORDER BY ALL""").fetchnumpy()


def slope(x, y, w) -> float:
    """Weighted least-squares slope of y on x; nan when the weighted x values do not vary."""
    xs = np.asarray(x)[np.asarray(w) > 0]
    if xs.size == 0 or np.all(xs == xs[0]):
        return float("nan")
    x, y = x - np.average(x, weights=w), y - np.average(y, weights=w)
    return float((w * x * y).sum() / (w * x * x).sum())


def main():
    con = duckdb.connect(str(DB_PATH), read_only=True)
    con.execute(BASE)
    for t in (20, 30, 45):
        checkpoint(con, f"cp{t}", f"live_at + INTERVAL {t} SECOND")
    con.execute(f"""CREATE TEMP TABLE split AS
        SELECT team, game_id, percent_rank() OVER (PARTITION BY team ORDER BY started_at, game_id) < {TRAIN_FRAC} AS train
        FROM (SELECT DISTINCT t.team, t.game_id, g.started_at FROM trr t JOIN dim_games g USING (game_id))""")
    rng = np.random.default_rng(0)
    print(f"{'metric':<40}{'cells':>6}{'teams':>6}{'slope':>7}{'95% CI':>16}{'claims':>8}{'same dir':>10}{'gap train>test':>18}  verdict")
    runs = [(n, q, False) for n, q in METRICS.items()]
    runs += [("CONTROL shipped habits", CONTROL, False), ("CONTROL, 'more than league' only", CONTROL, True)]
    runs += [("pooled " + n, pooled(q), False) for n, q in METRICS.items() if not n.startswith("A3")]
    for name, sql, more_only in runs:
        c = cells(con, sql)
        team, x, y, w, se = (np.asarray(c[k]) for k in ("team", "g_train", "g_test", "n_test", "se"))
        b = slope(x, y, w)
        ids = np.unique(team)
        by = [np.flatnonzero(team == i) for i in ids]
        bs = []
        for _ in range(BOOT):
            i = np.concatenate([by[k] for k in rng.integers(0, len(by), len(by))])
            bs.append(slope(x[i], y[i], w[i]))
        lo, hi = np.nanpercentile(bs, [2.5, 97.5])
        cl = (se > 0) & (np.abs(x) >= 2 * se) & ((x > 0) | (not more_only))
        n = int(cl.sum())
        sg = np.sign(x[cl])
        same = float((np.sign(y[cl]) == sg).mean()) if n else float("nan")
        ok = lo > 0 and b >= MIN_SLOPE and n >= MIN_CLAIMS and same >= MIN_SAME
        k = 1 if "(s)" in name else 100
        tr, te = (float((v[cl] * sg).mean()) * k if n else float("nan") for v in (x, y))
        print(f"{name:<40}{len(x):>6}{len(ids):>6}{b:>7.2f}{f'{lo:.2f} to {hi:.2f}':>16}{n:>8}{same:>10.0%}{f'{tr:.1f} > {te:.1f}':>18}  {'PASS' if ok else 'fail'}")
    con.close()


if __name__ == "__main__":
    main()
