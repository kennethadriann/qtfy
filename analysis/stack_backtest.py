"""Does a skill give a stack away? Judged on later games only.

For every game: a skill used in the first 10 s, seen in 12+ of the team's EARLIER rounds, forecasts how often a
site is stacked. We compare that with the team's usual stack rate from the same earlier games. Prints totals only.
usage: python -m analysis.stack_backtest
"""
import duckdb

from pipeline.config import DB_PATH

JUDGED = """
CREATE OR REPLACE TEMP TABLE judged AS
WITH sites AS (SELECT DISTINCT map, area FROM mart_stacks),
d AS (SELECT f.*, g.started_at FROM fct_defense_setup f JOIN dim_games g ON g.game_id = f.game_id),
base AS (SELECT team_id, d.map, area, game_id, started_at, count(*) n, count(*) FILTER (WHERE stack = area) k FROM d JOIN sites s ON s.map = d.map GROUP BY ALL),
bp AS (SELECT *, sum(n) OVER w pn, sum(k) OVER w pk FROM base
       WINDOW w AS (PARTITION BY team_id, map, area ORDER BY started_at, game_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)),
sk AS (SELECT d.team_id, d.map, f.ability, f.zone, s.area, d.game_id, d.started_at, count(*) n, count(*) FILTER (WHERE stack = s.area) k
       FROM d JOIN fct_round_ability f ON (f.team_id, f.game_id, f.round_num) = (d.team_id, d.game_id, d.round_num)
       JOIN sites s ON s.map = d.map WHERE f.first_cast_s <= 10 AND f.zone <> 'Unknown' GROUP BY ALL),
sp AS (SELECT *, sum(n) OVER w pn, sum(k) OVER w pk, sum((k > 0)::INT) OVER w pg FROM sk
       WINDOW w AS (PARTITION BY team_id, map, ability, zone, area ORDER BY started_at, game_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)),
j AS (SELECT sp.*, bp.n game_n, bp.k game_k, bp.pk / bp.pn usual, (sp.pk + 8 * bp.pk / bp.pn) / (sp.pn + 8) fc
      FROM sp JOIN bp USING (team_id, map, area, game_id) WHERE sp.pn >= 12 AND bp.pn >= 30)
SELECT * FROM j"""

SUMMARY = """
SELECT CASE WHEN fc - usual >= .20 THEN 'a 20+' WHEN fc - usual >= .10 THEN 'b 10-20' WHEN fc - usual > -.10 THEN 'c near usual' ELSE 'd 10+ lower' END gap,
       count(*) tests, count(DISTINCT team_id) teams, sum(n) rounds, round(sum(fc * n) / sum(n), 3) said,
       round(sum(k) / sum(n), 3) happened, round(sum(usual * n) / sum(n), 3) usual,
       round(avg((abs(k / n - fc) < abs(k / n - usual))::INT), 2) closer
FROM judged GROUP BY ALL ORDER BY 1"""

# The strong signals again, against the same games without the skill, and at a later moment.
LATER = """
WITH snaps AS (SELECT game_id, round_num, occurred_at AS snap_at, max(event_id) AS event_id FROM raw_positions GROUP BY ALL),
cp AS (SELECT game_id, round_num, map, live_at + to_seconds({s}) AS cp_at FROM dim_rounds WHERE live_at IS NOT NULL),
s AS (SELECT cp.*, snaps.event_id FROM cp ASOF JOIN snaps ON snaps.game_id = cp.game_id AND snaps.round_num = cp.round_num
      AND snaps.snap_at <= cp.cp_at WHERE date_diff('millisecond', snaps.snap_at, cp.cp_at) <= 5000),
who AS (SELECT s.game_id, s.round_num, p.team_id, p.player_id, arg_min(k.super_region, (p.x - k.x) ^ 2 + (p.y - k.y) ^ 2) AS area
        FROM s JOIN raw_positions p ON p.event_id = s.event_id AND p.alive AND p.x IS NOT NULL
        JOIN fct_team_rounds t ON t.game_id = s.game_id AND t.round_num = s.round_num AND t.team_id = p.team_id AND t.side = 'defender'
        JOIN dim_callouts k ON k.map = s.map GROUP BY ALL),
strong AS (SELECT * FROM judged WHERE fc - usual >= .20 AND pg >= 2),
r AS (SELECT g.team_id, g.game_id, g.ability, g.zone, g.area, w.round_num, count(*) FILTER (WHERE w.area = g.area) AS there
      FROM strong g JOIN who w ON w.team_id = g.team_id AND w.game_id = g.game_id GROUP BY ALL HAVING count(*) = 5)
SELECT {s} AS seconds, f.ability IS NOT NULL AS skill_used, count(*) AS rounds, round(avg((there >= 3)::INT), 3) AS stacked
FROM r LEFT JOIN fct_round_ability f ON f.team_id = r.team_id AND f.game_id = r.game_id AND f.round_num = r.round_num
     AND f.ability = r.ability AND f.zone = r.zone AND f.first_cast_s <= 10
GROUP BY ALL ORDER BY 2"""

if __name__ == "__main__":
    con = duckdb.connect(str(DB_PATH), read_only=True)
    con.execute(JUDGED)
    con.sql(SUMMARY).show(max_width=200)
    for sec in (10, 30):
        con.sql(LATER.format(s=sec)).show()
