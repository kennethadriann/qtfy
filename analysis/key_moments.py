"""Find the moments that mattered most: round, clock and how far each one moved the MAP win chance.

importance = |change in round win chance at the event| x map leverage of that round
  round win chance : fct_winprob (out-of-fold predictions)
  map leverage     : P(win map | win this round) - P(win map | lose it), first to 13, win by 2, every
                     round treated as 50/50, so it depends on the score only and not on who is stronger

One moment per round (its biggest). Prints a short local watch list; round-level, so never export or commit output.

usage: python -m analysis.key_moments <team name or id> <map> [n]
"""
from __future__ import annotations

import sys
from functools import lru_cache

import duckdb

from pipeline.config import DB_PATH


@lru_cache(None)
def map_win(us: int, them: int) -> float:
    if us >= 12 and them >= 12:  # overtime: only the difference matters
        return {2: 1.0, 1: 0.75, 0: 0.5, -1: 0.25, -2: 0.0}[max(-2, min(2, us - them))]
    if us >= 13 or them >= 13:  # a few feeds record rounds after the map is decided
        return float(us > them)
    return (map_win(us + 1, them) + map_win(us, them + 1)) / 2


def leverage(us: int, them: int) -> float:
    return map_win(us + 1, them) - map_win(us, them + 1)


SQL = """
WITH g AS (SELECT gt.game_id, gt.team_id, gt.team_name team, d.map, o.team_name opp, d.started_at::DATE played
           FROM dim_game_teams gt JOIN dim_game_teams o ON o.game_id = gt.game_id AND o.team_id <> gt.team_id
           JOIN dim_games d ON d.game_id = gt.game_id WHERE d.valid {only}),
score AS (SELECT t.team_id, t.game_id, t.round_num, t.side, t.won,
            coalesce(sum(t.won::INT) OVER w, 0)::INT us, coalesce(sum((NOT t.won)::INT) OVER w, 0)::INT them
          FROM fct_team_rounds t JOIN g USING (game_id, team_id)
          WINDOW w AS (PARTITION BY t.team_id, t.game_id ORDER BY t.round_num ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)),
p AS (SELECT s.game_id, s.round_num, s.event_id, s.type, s.occurred_at, s.round_time_s, s.att_alive, s.def_alive, w.p_att,
        lag(w.p_att) OVER o prev, lag(s.att_alive) OVER o a0, lag(s.def_alive) OVER o d0
      FROM fct_round_state s JOIN fct_winprob w USING (event_id) WHERE s.game_id IN (SELECT game_id FROM g)
      WINDOW o AS (PARTITION BY s.game_id, s.round_num ORDER BY s.occurred_at, s.env_seq, s.ev_idx)),
start AS (SELECT game_id, min(started_at) t0 FROM dim_rounds GROUP BY 1)
SELECT g.team_id, g.map, p.game_id, g.played, g.opp, score.side, score.won, score.us, score.them, p.round_num, p.round_time_s,
       date_diff('second', start.t0, p.occurred_at) into_map, p.type,
       CASE WHEN score.side = 'attacker' THEN p.prev ELSE 1 - p.prev END before,
       CASE WHEN score.side = 'attacker' THEN p.p_att ELSE 1 - p.p_att END after,
       CASE WHEN score.side = 'attacker' THEN p.a0 ELSE p.d0 END us0, CASE WHEN score.side = 'attacker' THEN p.d0 ELSE p.a0 END th0,
       CASE WHEN score.side = 'attacker' THEN p.att_alive ELSE p.def_alive END us1,
       CASE WHEN score.side = 'attacker' THEN p.def_alive ELSE p.att_alive END th1
FROM p JOIN g USING (game_id) JOIN score ON score.game_id = p.game_id AND score.round_num = p.round_num AND score.team_id = g.team_id JOIN start USING (game_id)
WHERE p.prev IS NOT NULL
QUALIFY row_number() OVER (PARTITION BY g.team_id, p.game_id, p.round_num ORDER BY abs(p.p_att - p.prev) DESC, p.occurred_at) = 1
"""


def mmss(s: float) -> str:
    return f"{int(s) // 60}:{int(s) % 60:02d}"


def moments(con: duckdb.DuckDBPyConnection, team: str | None = None, map_: str | None = None) -> list[dict]:
    """One team and map, or every team and map when both are left out."""
    one = team is not None
    cur = con.execute(SQL.replace("{only}", "AND ? IN (gt.team_id, gt.team_name) AND d.map = ?" if one else ""),
                      [team, map_] if one else [])
    cols = [c[0] for c in cur.description]
    rows = [dict(zip(cols, r)) for r in cur.fetchall()]
    for r in rows:
        r["leverage"] = leverage(r["us"], r["them"])
        r["importance"] = abs(r["after"] - r["before"]) * r["leverage"]
    return sorted(rows, key=lambda r: -r["importance"])


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    rows = moments(duckdb.connect(str(DB_PATH), read_only=True), sys.argv[1], sys.argv[2])
    print(f"{len(rows)} rounds")
    for r in rows[: int(sys.argv[3]) if len(sys.argv) == 4 else 6]:
        print(f"{r['played']} vs {r['opp']}, round {r['round_num']} ({r['us']}-{r['them']}, {r['side']}), {mmss(r['round_time_s'])} into the round, "
              f"~{mmss(r['into_map'])} into the map: {r['us0']}v{r['th0']} -> {r['us1']}v{r['th1']}, round chance "
              f"{r['before']:.0%} -> {r['after']:.0%}, map swing {r['importance']:.0%}, {'won' if r['won'] else 'lost'}")
