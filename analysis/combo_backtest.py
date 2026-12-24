"""Do combos come back? For every game, judge each combo from that team's EARLIER games only.

A combo is tested once the team has done it in 4+ rounds and 2+ earlier games. It is "right" when the next game's rate is closer to
our forecast than to other teams' rate, the same rule as the sealed briefs. Prints totals only.
usage: python -m analysis.combo_backtest
"""
import duckdb

from pipeline.config import DB_PATH

SQL = """
WITH ag AS (SELECT team_id, game_id, round_num, map, side, list_sort(list(DISTINCT agent)) AS five FROM fct_team_round_agents GROUP BY ALL),
seen AS (SELECT team_id, map, side, parts, any_value(agents) agents FROM fct_combos GROUP BY ALL HAVING count(*) >= 4 AND count(DISTINCT game_id) >= 2),
combos AS (SELECT DISTINCT map, side, parts, agents FROM seen),
n AS (SELECT s.team_id, s.map, s.side, s.parts, a.game_id, count(*) n FROM seen s
      JOIN ag a ON a.team_id = s.team_id AND a.map = s.map AND a.side = s.side AND list_has_all(a.five, s.agents) GROUP BY ALL),
k AS (SELECT team_id, map, side, parts, game_id, count(*) k FROM fct_combos GROUP BY ALL),
five AS (SELECT map, side, five, team_id, count(*) c FROM ag GROUP BY ALL),
trios AS (SELECT DISTINCT map, side, agents FROM combos),
ln AS (SELECT t.map, t.side, t.agents, f.team_id, sum(f.c) c FROM trios t JOIN five f ON f.map = t.map AND f.side = t.side
       AND list_has_all(f.five, t.agents) GROUP BY ALL),
lnt AS (SELECT map, side, agents, sum(c) c FROM ln GROUP BY ALL),
lk AS (SELECT map, side, parts, sum(k) k FROM k GROUP BY ALL),
tk AS (SELECT team_id, map, side, parts, sum(k) k FROM k GROUP BY ALL),
g AS (SELECT n.*, coalesce(k.k, 0) k, d.started_at,
             greatest(lk.k - tk.k, 0) / nullif(lnt.c - ln.c, 0) AS league, len(n.parts) AS size
      FROM n LEFT JOIN k USING (team_id, map, side, parts, game_id) JOIN dim_games d ON d.game_id = n.game_id
      JOIN seen s USING (team_id, map, side, parts) JOIN lk USING (map, side, parts) JOIN tk USING (team_id, map, side, parts)
      JOIN lnt ON lnt.map = n.map AND lnt.side = n.side AND lnt.agents = s.agents
      JOIN ln ON ln.map = n.map AND ln.side = n.side AND ln.agents = s.agents AND ln.team_id = n.team_id),
p AS (SELECT *, sum(n) OVER w pn, sum(k) OVER w pk, count(*) OVER w pg, sum((k > 0)::INT) OVER w pu FROM g
      WINDOW w AS (PARTITION BY team_id, map, side, parts ORDER BY started_at, game_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)),
f AS (SELECT *, k / n AS actual, habit_forecast(pk, pn, league) AS fc FROM p WHERE pk >= 4 AND pu >= 2 AND n >= 4 AND league IS NOT NULL)
SELECT size, CASE WHEN fc - league >= .20 THEN 'a 20+' WHEN fc - league >= .10 THEN 'b 10-20' WHEN fc - league >= .05 THEN 'c 5-10' ELSE 'd <5' END edge,
       pu >= 0.5 * pg AS half_games, count(*) tests, count(DISTINCT team_id) teams,
       round(avg((abs(actual - fc) < abs(actual - league))::INT), 2) AS right_share, round(avg((k > 0)::INT), 2) AS seen_again,
       round(avg(fc), 3) said, round(sum(k) / sum(n), 3) happened, round(avg(league), 3) league
FROM f GROUP BY ALL ORDER BY 1, 2, 3"""

if __name__ == "__main__":
    con = duckdb.connect(str(DB_PATH), read_only=True)
    con.sql(SQL).show(max_width=200)
