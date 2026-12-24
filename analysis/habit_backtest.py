"""Do the app's shipped habit claims hold on games they were not learned from? Prints aggregates only; writes nothing.

Applies the card rule of export/insights.py + the usage labels of models/60_mart_utility.sql to a TRAIN subset of
each team's games, then reads the same cell on the remaining games.
  split 'newer' : train = older 70% of each team's games, test = newer 30%
  split 'random': random 70/30 by game (same amount of data, no time gap). Better here than on 'newer' = teams
                  change over time; just as bad = the label is overconfident to begin with.

usage: python -m analysis.habit_backtest
"""
from __future__ import annotations

import duckdb

from pipeline.config import DB_PATH

SPLITS = {"newer": "g.started_at, x.game_id", "random": "hash(x.game_id || x.team_id)"}


def build(con, order: str) -> None:
    """Temp tables split, played, used, lg, claims, res for one split (`order` ranks each team's games)."""
    con.execute(f"""
        CREATE OR REPLACE TEMP TABLE split AS
        SELECT x.team_id, x.game_id, percent_rank() OVER (PARTITION BY x.team_id ORDER BY {order}) < 0.7 AS train
        FROM (SELECT DISTINCT team_id, game_id FROM fct_team_rounds) x JOIN dim_games g USING (game_id);
        CREATE OR REPLACE TEMP TABLE played AS
        SELECT team_id, map, side, agent, train, count(*) n, count(DISTINCT game_id) games
        FROM fct_team_round_agents JOIN split USING (team_id, game_id) GROUP BY ALL;
        CREATE OR REPLACE TEMP TABLE used AS
        SELECT team_id, map, side, agent, ability, zone, train, count(*) k
        FROM fct_round_ability JOIN split USING (team_id, game_id)
        WHERE zone NOT LIKE 'Attacker %' AND zone NOT LIKE 'Defender %' AND zone <> 'Unknown' GROUP BY ALL;
        CREATE OR REPLACE TEMP TABLE lg AS
        WITH u AS (SELECT map, side, agent, ability, zone, train, sum(k) k FROM used GROUP BY ALL),
             p AS (SELECT map, side, agent, train, sum(n) n FROM played GROUP BY ALL)
        SELECT u.*, u.k / p.n AS rate FROM u JOIN p USING (map, side, agent, train);
        CREATE OR REPLACE TEMP TABLE claims AS
        WITH s AS (  -- shipped league rate (lusage): only teams with >= 1 cast in the cell, k <= n guard
            SELECT map, side, agent, ability, zone, train, sum(u.k) / sum(p.n) AS league_ship
            FROM used u JOIN played p USING (team_id, map, side, agent, train) WHERE u.k <= p.n GROUP BY ALL)
        SELECT u.*, p.n, p.games, u.k / p.n AS rate, l.rate AS league, s.league_ship,
               (u.k / p.n - s.league_ship) / sqrt(s.league_ship * (1 - s.league_ship) / p.n + 1e-9) AS z
        FROM used u JOIN played p USING (team_id, map, side, agent, train) JOIN lg l USING (map, side, agent, ability, zone, train)
        JOIN s USING (map, side, agent, ability, zone, train)
        WHERE u.train AND u.k >= 8 AND u.k <= p.n AND u.k / p.n > s.league_ship;
        CREATE OR REPLACE TEMP TABLE res AS
        SELECT c.*, CASE WHEN c.n >= 20 AND c.z >= 2.5 THEN 'solid' WHEN c.z >= 1.5 THEN 'maybe' END AS lab,
               p.n AS n2, coalesce(u.k, 0) / p.n AS rate2, coalesce(l.rate, 0) AS league2
        FROM claims c JOIN played p ON p.team_id=c.team_id AND p.map=c.map AND p.side=c.side AND p.agent=c.agent AND NOT p.train
        LEFT JOIN used u ON u.team_id=c.team_id AND u.map=c.map AND u.side=c.side AND u.agent=c.agent AND u.ability=c.ability
             AND u.zone=c.zone AND NOT u.train
        LEFT JOIN lg l ON l.map=c.map AND l.side=c.side AND l.agent=c.agent AND l.ability=c.ability AND l.zone=c.zone AND NOT l.train
        WHERE c.z >= 1.5 AND p.n >= 10""")


def main():
    con = duckdb.connect(str(DB_PATH), read_only=True)
    for split, order in SPLITS.items():
        build(con, order)
        print(f"\n== split: {split}   (mean over claims; test cells have >= 10 rounds with the agent)")
        print(f"   {'label':<7}{'learned from':<14}{'claims':>7}{'teams':>6} | {'claimed':>8}{'league':>8} | {'later':>7}{'league':>8} | {'gap kept':>9}{'still above':>13}")
        for r in con.execute("""
            SELECT lab, CASE WHEN grouping(b) = 1 THEN 'all' ELSE b END b, count(*), count(DISTINCT team_id), avg(rate), avg(league), avg(rate2), avg(league2),
                   avg(rate2 - league2) / avg(rate - league), avg((rate2 > league2)::INT)
            FROM (SELECT *, CASE WHEN games <= 2 THEN '1-2 games' WHEN games <= 5 THEN '3-5 games' ELSE '6+ games' END b FROM res)
            GROUP BY GROUPING SETS ((lab), (lab, b)) ORDER BY lab DESC, grouping(b) DESC, 2""").fetchall():
            print(f"   {r[0]:<7}{r[1]:<14}{r[2]:>7}{r[3]:>6} | {r[4]:>8.0%}{r[5]:>8.0%} | {r[6]:>7.0%}{r[7]:>8.0%} | {r[8]:>9.0%}{r[9]:>13.0%}")
    con.close()


if __name__ == "__main__":
    main()
