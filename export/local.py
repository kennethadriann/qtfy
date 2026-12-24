"""Local-only views: sealed briefs and rounds to watch. NEVER commit, deploy or upload this output.

Per-match results and round times are finer than the licence rule for shipped data
(team × map × side × ability × zone), so they go to build/local/ (gitignored) and only the Vite dev
server can serve them (app/vite.config.ts). The public app shows the aggregate scorecard instead.

    python -m export.local
"""
from __future__ import annotations

import json
import pathlib

import duckdb

from analysis.key_moments import mmss, moments
from export.insights import label
from export.local_rounds import plain_name, write as write_rounds
from export.run import ROOT, _rows, clean

OUT = ROOT / "build" / "local"
OWN = ("Cloud9", "Cloud9 GC")
PER_OUTCOME = 3  # rounds to watch where the habit held, and where it was beaten


def call_text(r: dict) -> str:
    where = f"{label(r['ability'])} from {r['zone']}"
    return f"{label(r['agent'])} {where}" + (", set before barriers drop" if (r["prior_setup_share"] or 0) >= 0.5 else "")


def briefs(con) -> list[dict]:
    rows = _rows(con, """
        SELECT b.*, us.team_name AS us, them.team_name AS opponent, g.event, g.started_at::DATE::VARCHAR AS played,
               ug.score AS us_score, tg.score AS them_score,
               (SELECT count(DISTINCT h.game_id) FROM fct_habit_game h WHERE h.team_id = b.team_id
                AND h.map = b.map AND h.started_at < b.started_at) AS map_games_before
        FROM mart_brief_calls b
        JOIN dim_game_teams tg ON tg.game_id = b.game_id AND tg.team_id = b.team_id
        JOIN dim_game_teams ug ON ug.game_id = b.game_id AND ug.team_id <> b.team_id
        JOIN dim_teams us ON us.team_id = ug.team_id JOIN dim_teams them ON them.team_id = b.team_id
        JOIN dim_games g ON g.game_id = b.game_id
        WHERE us.team_name IN ('Cloud9', 'Cloud9 GC')
        ORDER BY g.started_at DESC, b.game_id, b.side, b.call_rank""")
    out: dict[str, dict] = {}
    for r in rows:
        b = out.setdefault(r["game_id"], {
            "id": len(out), "us": r["us"], "opponent": r["opponent"], "team_id": r["team_id"], "event": r["event"],
            "played": r["played"], "map": r["map"], "score": [r["us_score"], r["them_score"]],
            "prior_games": r["map_games_before"], "calls": []})
        b["calls"].append({
            "side": r["side"], "agent": r["agent"], "ability": r["ability"], "zone": r["zone"], "text": call_text(r),
            "forecast": r["forecast"], "league": r["league"], "prior_rounds": r["prior_n"], "prior_with": r["prior_k"],
            "confidence": r["confidence"],
            "actual": r["actual"], "rounds": r["n"], "rounds_with": r["k"], "outcome": r["outcome"]})
    return [b for b in out.values() if len(b["calls"]) >= 3]


def watch(con) -> dict:
    """Per opponent and map: rounds where their strongest current habit was on, won (held) and lost (beaten)."""
    by_round = {(r["team_id"], r["game_id"], r["round_num"]): r for r in moments(con)}
    used: dict = {}
    for team, side, ability, zone, game, rnd in con.execute(
            "SELECT DISTINCT team_id, side, ability, zone, game_id, round_num FROM fct_round_ability").fetchall():
        used.setdefault((team, side, ability, zone), []).append((team, game, rnd))
    out: dict = {}
    for t in _rows(con, """
        SELECT m.team_id, m.team_name, m.map, m.side, m.agent, m.ability, m.zone
        FROM mart_utility_impact m
        WHERE m.zone <> 'ALL' AND m.usage_edge_confidence IN ('solid', 'maybe') AND m.usage_rate > m.league_usage_rate
          AND m.zone NOT LIKE 'Attacker %' AND m.zone NOT LIKE 'Defender %'
        QUALIFY row_number() OVER (PARTITION BY m.team_id, m.map, m.side
                                   ORDER BY m.forecast - m.league_usage_rate DESC, m.ability) = 1
        ORDER BY m.team_id, m.map"""):
        rows = [by_round[k] for k in used[(t["team_id"], t["side"], t["ability"], t["zone"])] if k in by_round]
        rows = sorted((r for r in rows if r["map"] == t["map"]),
                      key=lambda r: (-r["importance"], str(r["played"]), r["game_id"], r["round_num"]))
        picked = [r for won in (True, False) for r in [x for x in rows if x["won"] is won][:PER_OUTCOME]]
        out.setdefault(t["team_id"], {}).setdefault(t["map"], {})[t["side"]] = {
            "habit": f"{label(t['agent'])} {label(t['ability'])} from {t['zone']}",
            "rounds": [{"opponent": plain_name(r["opp"]), "played": str(r["played"]), "round": r["round_num"],
                        "score": [r["us"], r["them"]], "clock": mmss(r["round_time_s"]), "into_map": mmss(r["into_map"]),
                        "before": r["before"], "after": r["after"], "alive": [r["us0"], r["th0"], r["us1"], r["th1"]],
                        "swing": r["importance"], "won": r["won"]} for r in picked]}
    return out


def main() -> None:
    from pipeline.config import DB_PATH
    con = duckdb.connect(str(DB_PATH), read_only=True)
    OUT.mkdir(parents=True, exist_ok=True)
    b = briefs(con)
    w = watch(con)
    for name, doc in (("briefs", b), ("watch", w)):
        (OUT / f"{name}.json").write_text(json.dumps(clean(doc), separators=(",", ":"), ensure_ascii=False))
    n = write_rounds(con, OUT)
    print(f"local only: {len(b)} sealed briefs, round lists for {n} teams, watch lists for {len(w)} teams -> {OUT}")


if __name__ == "__main__":
    main()
