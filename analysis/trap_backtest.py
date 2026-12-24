"""Does the least-trapped site stay open in the team's NEXT game on that map? Strict: earlier games only.

usage: python -m analysis.trap_backtest   (prints aggregates only)
"""
import duckdb

from pipeline.config import DB_PATH

SQL = """
WITH h AS (
    SELECT *, sum(k) OVER w / nullif(sum(n) OVER w, 0) AS past, count(*) OVER w AS games
    FROM fct_trap_game
    WINDOW w AS (PARTITION BY team_id, map, area ORDER BY started_at ROWS BETWEEN 5 PRECEDING AND 1 PRECEDING)
), g AS (
    SELECT team_id, game_id, map, count(*) AS sites, arg_min(area, past) AS open_site,
           min(past) AS lo, (sum(past) - min(past)) / (count(*) - 1) AS others,
           min(k / n) AS now_lo, arg_min(k / n, past) AS now_open,
           (sum(k / n) - arg_min(k / n, past)) / (count(*) - 1) AS now_others
    FROM h WHERE games >= 3 AND n >= 8 GROUP BY ALL HAVING count(*) >= 2 AND count(past) = count(*)
)
SELECT least(floor((others - lo) * 5) / 5, 0.6) AS past_gap, count(*) AS games,
       avg(lo) AS past_open, avg(others) AS past_other, avg(now_open) AS next_open, avg(now_others) AS next_other,
       avg((now_open < now_others)::INT) AS stayed_lower, avg((now_open <= now_lo)::INT) AS still_lowest,
       avg(1.0 / sites) AS chance
FROM g GROUP BY ROLLUP (past_gap) ORDER BY past_gap
"""

if __name__ == "__main__":
    for r in duckdb.connect(str(DB_PATH), read_only=True).execute(SQL).fetchall():
        print(" | ".join("all" if x is None else f"{x:.2f}" if isinstance(x, float) else str(x) for x in r))
