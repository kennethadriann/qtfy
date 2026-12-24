"""Local-only drill-down: every round behind a habit, with the time of the first cast.

NEVER commit, deploy or upload this output (see export/local.py). It lists the same rows that
mart_utility_impact counts, so a habit's list is always as long as its "N of M rounds".

One file per team: {map: {games, rounds, attacker|defender: {agents, habits}}}
  games   [{opponent, played, score: [them, opponent]}], newest first
  rounds  {game index: [[round, score for, score against, won, seconds from map start to barriers down]]}
  agents  {agent: {game index: [rounds the agent was fielded]}}
  habits  {"ability|zone": [[game index, round, first cast in seconds after barriers drop, after plant,
                             next kill (1 theirs, -1 the opponent's, 0 none), its time, was it first blood,
                             plant time or null]]}
  combos  [{parts: [[agent, ability, zone, seconds after the first one]], rounds, of, games, league, first}]
"""
from __future__ import annotations

import json
import pathlib
import re

MIN_ROUNDS = 5  # habits seen less often than this are never plotted in the app


def plain_name(name: str) -> str:
    """'MIBR (1)' -> 'MIBR': the feed numbers teams that share a name."""
    return re.sub(r" \(\d+\)$", "", name)


GAMES = """
    SELECT gt.team_id, g.map, g.game_id, o.team_name, g.started_at::DATE::VARCHAR, gt.score, o.score
    FROM dim_game_teams gt
    JOIN dim_game_teams o ON o.game_id = gt.game_id AND o.team_id <> gt.team_id
    JOIN dim_games g ON g.game_id = gt.game_id
    WHERE (gt.team_id, gt.game_id) IN (SELECT DISTINCT team_id, game_id FROM fct_team_rounds)
    ORDER BY gt.team_id, g.map, g.started_at DESC, g.game_id"""
ROUNDS = """
    SELECT t.team_id, t.game_id, t.round_num,
           coalesce(sum(t.won::INT) OVER w, 0)::INT, coalesce(sum((NOT t.won)::INT) OVER w, 0)::INT, t.won,
           date_diff('second', min(r.started_at) OVER (PARTITION BY t.team_id, t.game_id), r.live_at)
    FROM fct_team_rounds t JOIN dim_rounds r USING (game_id, round_num)
    WINDOW w AS (PARTITION BY t.team_id, t.game_id ORDER BY t.round_num
                 ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
    ORDER BY t.team_id, t.game_id, t.round_num"""
AGENTS = """
    SELECT team_id, side, agent, game_id, round_num FROM fct_team_round_agents
    ORDER BY team_id, game_id, round_num, agent"""
HABITS = """
    SELECT f.team_id, f.side, f.ability, f.zone, f.game_id, f.round_num, round(f.first_cast_s, 1)::DOUBLE,
           coalesce(f.first_cast_s >= r.plant_s, false),
           CASE WHEN f.next_kill_ours THEN 1 WHEN NOT f.next_kill_ours THEN -1 ELSE 0 END,
           round(f.next_kill_s, 1)::DOUBLE, f.before_first_blood, round(r.plant_s, 1)::DOUBLE
    FROM fct_what_next f
    JOIN mart_utility_impact m USING (team_id, map, side, ability, zone)
    JOIN (SELECT game_id, round_num, date_diff('millisecond', live_at, plant_at) / 1000.0 AS plant_s FROM dim_rounds) r
      ON r.game_id = f.game_id AND r.round_num = f.round_num
    WHERE m.rounds_with_cast >= ? AND f.zone <> 'Unknown'
    ORDER BY f.team_id, f.game_id, f.round_num, f.ability, f.zone"""

COMBOS = """
    SELECT team_id, map, side, parts, delays, k, n, games_used, round(league, 3)::DOUBLE, round(first_s, 1)::DOUBLE
    FROM mart_combos ORDER BY team_id, map, side, forecast - league DESC, k DESC, parts"""
MAX_COMBOS = 6


def add_combos(con, out: dict) -> None:
    """The clearest combos first. One that repeats two skills of a combo already listed is left out."""
    for team, map_, side, parts, delays, k, n, games, league, first in con.execute(COMBOS).fetchall():
        combos = out[team][map_][side]["combos"]
        repeat = any(len(set(parts) & {"|".join(p[:3]) for p in c["parts"]}) >= 2 for c in combos)
        if len(combos) < MAX_COMBOS and not repeat:
            order = sorted(zip(delays, parts))
            combos.append({"parts": [[*p.split("|"), round(d - order[0][0], 1)] for d, p in order],
                           "rounds": k, "of": n, "games": games, "league": league, "first": first})


def rounds(con) -> dict[str, dict]:
    out: dict[str, dict] = {}
    at: dict[tuple, tuple[dict, int]] = {}  # (team, game) -> (map entry, game index)
    for team, map_, game, opp, played, us, them in con.execute(GAMES).fetchall():
        m = out.setdefault(team, {}).setdefault(map_, {
            "games": [], "rounds": {}, "attacker": {"agents": {}, "habits": {}, "combos": []},
            "defender": {"agents": {}, "habits": {}, "combos": []}})
        at[(team, game)] = (m, len(m["games"]))
        m["games"].append({"opponent": plain_name(opp), "played": played, "score": [us, them]})
    for team, game, rnd, us, them, won, live in con.execute(ROUNDS).fetchall():
        m, g = at[(team, game)]
        known = us + them == rnd - 1  # a few feeds miss a round: no score is better than a wrong one
        m["rounds"].setdefault(g, []).append([rnd, us if known else None, them if known else None, won, live])
    for team, side, agent, game, rnd in con.execute(AGENTS).fetchall():
        m, g = at[(team, game)]
        m[side]["agents"].setdefault(agent, {}).setdefault(g, []).append(rnd)
    for team, side, ability, zone, game, rnd, *rest in con.execute(HABITS, [MIN_ROUNDS]).fetchall():
        m, g = at[(team, game)]
        m[side]["habits"].setdefault(f"{ability}|{zone}", []).append([g, rnd, *rest])
    add_combos(con, out)
    return out


def write(con, out_dir: pathlib.Path) -> int:
    d = out_dir / "rounds"
    d.mkdir(parents=True, exist_ok=True)
    docs = rounds(con)
    for team, doc in docs.items():
        (d / f"{team}.json").write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False))
    return len(docs)
