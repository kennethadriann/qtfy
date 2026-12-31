"""Aggregate export for the app: build/qtfy.duckdb -> app/data/*.json.

LICENSE RULE: only aggregates leave the DB (team × map × side × ability × zone or coarser).
No event/game/series ids, round numbers, timestamps, player ids or per-round rows are exported.

    python -m export.run [--db build/qtfy.duckdb] [--out app/data] [--min-team-rounds 100]
"""
from __future__ import annotations

import argparse
import datetime as dt
import decimal
import json
import re
import math
import pathlib
import shutil

import duckdb

from export.insights import is_spawn, score, top_insights, worth

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS_MAPS = ROOT / "assets" / "maps"
DEFAULT_DB = ROOT / "build" / "qtfy.duckdb"
DEFAULT_OUT = ROOT / "app" / "public" / "data"

MIN_CELL_ROUNDS_PLAYED = 8
MIN_CELL_ROUNDS_WITH_CAST = 5
MIN_GAMES = 2  # nothing published may rest on one game: that would be a match result (data license)
FEATURED_MIN_ROUNDS = 200  # the landing view should rest on a well-sampled map
SIDES = ("attacker", "defender")

CELL_FIELDS = [
    "ability", "agent", "zone", "rounds_played", "rounds_with_cast", "casts", "setup_share", "median_cast_s",
    "usage_rate", "forecast", "league_usage_rate", "usage_z", "agent_recent",
    "league_impact", "league_impact_se", "league_rounds_with_cast",
    "impact", "impact_ci_lo", "impact_ci_hi", "win_rate_with", "win_rate_without",
    "usage_confidence", "usage_edge_confidence", "league_impact_confidence", "impact_confidence",
]
# Team files are columnar ({"cols": [...], "rows": [[...]]}) and omit league_* fields, which live
# once in league.json, so the app ships ~4x less JSON.
TEAM_CELL_FIELDS = [
    "ability", "agent", "zone", "rounds_played", "rounds_with_cast", "casts", "setup_share", "median_cast_s",
    "usage_rate", "forecast", "league_usage_rate", "usage_z", "agent_recent",
    "opening_rounds", "opening_won",
    "impact", "impact_ci_lo", "impact_ci_hi", "win_rate_with", "win_rate_without",
    "usage_confidence", "usage_edge_confidence", "impact_confidence",
]
LEAGUE_FIELDS = [
    "ability", "agent", "zone", "league_impact", "league_impact_se",
    "league_rounds_with_cast", "league_usage_rate", "league_impact_confidence",
]
FORBIDDEN_KEYS = {"event_id", "game_id", "round_num", "series_id", "player_id", "occurred_at"}


def clean(obj):
    """Round floats to 4 decimals, NaN/inf -> None, Decimal -> float, recursively."""
    if isinstance(obj, dict):
        return {k: clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, bool) or obj is None or isinstance(obj, (int, str)):
        return obj
    if isinstance(obj, decimal.Decimal):
        obj = float(obj)
    if isinstance(obj, float):
        return round(obj, 4) if math.isfinite(obj) else None
    return obj


def _rows(con, sql: str, params=None) -> list[dict]:
    cur = con.execute(sql, params or [])
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def _write_json(path: pathlib.Path, obj) -> pathlib.Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(clean(obj), separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    return path


def _assert_no_forbidden(obj, where: str) -> None:
    if isinstance(obj, dict):
        bad = FORBIDDEN_KEYS & obj.keys()
        if bad:
            raise ValueError(f"license guard: forbidden keys {sorted(bad)} in {where}")
        for v in obj.values():
            _assert_no_forbidden(v, where)
    elif isinstance(obj, list):
        for v in obj:
            _assert_no_forbidden(v, where)


def _others(table: str, k: str, n: str) -> str:
    """Rate per team, map and site over every OTHER team, which is what the app calls "other teams"."""
    return f"""WITH t AS (SELECT team_id, map, area, sum({k}) AS k, sum({n}) AS n FROM {table} GROUP BY ALL)
        SELECT team_id, map, area, (sum(k) OVER w - k) / nullif(sum(n) OVER w - n, 0) AS rate
        FROM t WINDOW w AS (PARTITION BY map, area)"""


def match_plan(con) -> dict:
    """(team_id, map) -> agents over the last 3 games, traps and plants per site over the last 5.

    Nothing here may rest on a single game: that would be per-match data (see the licence rule above)."""
    out: dict = {}
    for r in _rows(con, "SELECT * FROM mart_lineup"):
        key = (r.pop("team_id"), r.pop("map"))
        out[key] = {"form": r, "traps": [], "plants": []}
    league = {(r["team_id"], r["map"], r["area"]): r["rate"] for r in _rows(
        con, _others("fct_trap_game", "k", "n"))}
    for r in _rows(con, "SELECT * FROM mart_trap_areas WHERE games >= 2 ORDER BY area"):
        if (r["team_id"], r["map"]) not in out:   # one game only, or no agent data: nothing to ship
            continue
        out[(r["team_id"], r["map"])]["traps"].append(
            {"area": r["area"], "games": r["games"], "rounds": r["rounds"], "rounds_with_trap": r["rounds_with_trap"],
             "rate": r["trap_rate"], "league_rate": league[(r["team_id"], r["map"], r["area"])]})
    for r in _rows(con, "SELECT * FROM mart_plant_areas ORDER BY area"):
        if (r["team_id"], r["map"]) in out:
            out[(r["team_id"], r["map"])]["plants"].append({"area": r["area"], "plants": r["plants"]})
    stacks(con, out)
    scans(con, out)
    return out


MAX_SCANS = 5


def aimed_at(callouts: list[tuple], x: float, y: float, aim: float) -> str | None:
    """The callout closest to the aim line, 8 to 60 m ahead and at most 12 degrees off it. Direction only."""
    best = None
    for zone, cx, cy in callouts:
        dist = math.hypot(cx - x, cy - y)
        off = abs((math.degrees(math.atan2(cy - y, cx - x)) - aim + 540) % 360 - 180)
        if 800 <= dist <= 6000 and off <= 12 and (best is None or off < best[0]):
            best = (off, zone)
    return best and best[1]


def scans(con, plan: dict) -> None:
    """Adds "scans" per side: where they scan from and the way they usually aim, whole degrees, no positions."""
    callouts: dict = {}
    for r in _rows(con, "SELECT map, zone, x, y FROM dim_callouts"):
        callouts.setdefault(r["map"], []).append((r["zone"], r["x"], r["y"]))
    for r in _rows(con, """
        SELECT s.*, u.agent, u.rounds_with_cast, u.rounds_played, u.median_cast_s, u.setup_share
        FROM mart_scans s JOIN mart_utility_impact u USING (team_id, map, side, ability, zone)
        WHERE u.agent_recent IS DISTINCT FROM false ORDER BY u.rounds_with_cast DESC, s.ability, s.zone"""):
        p = plan.get((r["team_id"], r["map"]))
        if p is None or is_spawn(r["zone"]):
            continue
        side = p.setdefault("scans", {s: [] for s in SIDES})[r["side"]]
        if len(side) < MAX_SCANS:
            side.append({**{k: r[k] for k in ("agent", "ability", "zone", "rounds_with_cast", "rounds_played",
                                              "median_cast_s", "setup_share", "k", "n", "others")},
                         "deg": round(r["mean_aim"]) % 360,
                         "toward": aimed_at([c for c in callouts[r["map"]] if c[0] != r["zone"]], r["x"], r["y"], r["mean_aim"])})


def _has(con, table: str) -> bool:
    return bool(con.execute("SELECT count(*) FROM information_schema.tables WHERE table_name = ?", [table]).fetchone()[0])


def display_names(teams: list[dict]) -> dict:
    """team_id -> name to show. The feed numbers teams that share a name ('MIBR (1)'): drop the number, and when two
    teams would then read the same, add the circuit, or the last season when the circuit is the same too."""
    out = {t["team_id"]: re.sub(r" \(\d+\)$", "", t["team_name"]) for t in teams}
    def clash(tid):
        return sum(n == out[tid] for n in out.values()) > 1
    gc = [t["team_id"] for t in teams if t["circuit"] != "VCT" and clash(t["team_id"])
          and any(o["circuit"] == "VCT" and out[o["team_id"]] == out[t["team_id"]] for o in teams)]
    out.update({tid: f"{out[tid]} (Game Changers)" for tid in gc})
    same = [t for t in teams if clash(t["team_id"])]
    out.update({t["team_id"]: f"{out[t['team_id']]} ({t['last_season']})" for t in same if t.get("last_season")})
    return out


def is_full(p: dict, side: str) -> bool:
    """The match plan has a line-up, traps and scans, and on defense at least one skill that gives a stack away."""
    return bool(p.get("form") and p.get("traps") and p.get("scans", {}).get(side)
                and (side == "attacker" or p.get("stacks", {}).get("tells")))


def stacks(con, plan: dict) -> None:
    """Adds "stacks": how often each site holds 3+ defenders, and the skills that give a stack away."""
    league = {(r["team_id"], r["map"], r["area"]): r["rate"] for r in _rows(con, _others("mart_stacks", "stacked", "rounds"))}
    for r in _rows(con, "SELECT * FROM mart_stacks WHERE games >= 2 AND rounds >= 20 ORDER BY area"):
        key = (r["team_id"], r["map"])
        if key in plan:
            s = plan[key].setdefault("stacks", {"rounds": r["rounds"], "games": r["games"], "sites": [], "tells": []})
            s["sites"].append({"area": r["area"], "stacked": r["stacked"], "rate": r["stacked"] / r["rounds"],
                               "league_rate": league[(r["team_id"], r["map"], r["area"])], "avg": r["avg_defenders"]})
    for r in _rows(con, "SELECT * FROM mart_stack_tells ORDER BY gap DESC, rounds DESC, ability, zone, area"):
        s = plan.get((r["team_id"], r["map"]), {}).get("stacks")
        if s:
            s["tells"].append({**{k: r[k] for k in ("agent", "ability", "zone", "area", "stacked", "rounds", "usual")},
                               "forecast": r["usual"] + r["gap"]})


def scorecard(con) -> dict:
    """How QTFY's own past briefs did, league-wide. Every brief used earlier games only."""
    labels = {r.pop("confidence"): r for r in _rows(con, """
        SELECT confidence, count(*) FILTER (WHERE outcome <> 'not_tested') AS tested,
               count(*) FILTER (WHERE outcome = 'right') AS right,
               count(*) FILTER (WHERE outcome = 'not_tested') AS not_tested
        FROM mart_brief_calls GROUP BY confidence""")}
    bins = _rows(con, """
        SELECT least(floor(forecast * 10) / 10, 0.9) AS bin, count(*) AS n,
               sum(n * forecast) / sum(n) AS said, sum(n * actual) / sum(n) AS happened
        FROM fct_habit_forecast WHERE n >= 5 AND prior_games >= 2 AND prior_games_used > 0 AND lg_n >= 100
        GROUP BY 1 ORDER BY 1""")
    games = con.execute("SELECT count(DISTINCT (team_id, game_id)) FROM mart_brief_calls").fetchone()[0]
    return {"briefs": games, "labels": labels, "bins": bins}


def export(con, out: pathlib.Path, min_team_rounds: int = 100,
           assets_dir: pathlib.Path = ASSETS_MAPS) -> dict:
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    written: list[pathlib.Path] = []

    maps = _rows(con, """
        SELECT map, n_series, n_rounds FROM ref_maps WHERE in_scope ORDER BY map""")
    in_scope_maps = [m["map"] for m in maps]

    ev = con.execute("""
        SELECT count(DISTINCT series_id), count(DISTINCT game_id),
               count(DISTINCT (game_id, round_num))
        FROM fct_team_rounds""").fetchone()

    abilities = {r["ability"]: r["agent"] for r in _rows(
        con, "SELECT ability, agent FROM ref_ability_agent ORDER BY ability")}

    teams = _rows(con, """
        SELECT tr.team_id, coalesce(any_value(t.team_name), tr.team_id::VARCHAR) AS team_name,
               count(*) AS rounds,
               coalesce(any_value(c.circuit), 'VCT') AS circuit,
               coalesce(any_value(c.region), 'International') AS region,
               coalesce(any_value(c.events), []) AS events
        FROM fct_team_rounds tr LEFT JOIN dim_teams t USING (team_id)
        LEFT JOIN dim_team_context c USING (team_id)
        GROUP BY tr.team_id HAVING count(*) >= ?
        ORDER BY rounds DESC, tr.team_id""", [min_team_rounds])
    seasons = dict(con.execute("""SELECT gt.team_id, max(year(g.started_at)) FROM dim_game_teams gt
        JOIN dim_games g USING (game_id) GROUP BY 1""").fetchall()) if _has(con, "dim_game_teams") and _has(con, "dim_games") else {}
    names = display_names([{**t, "last_season": seasons.get(t["team_id"])} for t in teams])
    teams = [{**t, "team_name": names[t["team_id"]]} for t in teams]
    team_ids = [t["team_id"] for t in teams]

    team_maps: dict = {tid: [] for tid in team_ids}
    for r in _rows(con, """
        SELECT tr.team_id, tr.map, count(*) AS rounds,
               count(*) FILTER (WHERE side = 'attacker') AS attack_rounds,
               count(*) FILTER (WHERE side = 'defender') AS defense_rounds,
               avg(won::INT) AS win_rate
        FROM fct_team_rounds tr JOIN ref_maps m ON m.map = tr.map AND m.in_scope
        GROUP BY tr.team_id, tr.map HAVING count(DISTINCT tr.game_id) >= ?
        ORDER BY tr.team_id, rounds DESC, tr.map""", [MIN_GAMES]):
        if r["team_id"] in team_maps:
            team_maps[r.pop("team_id")].append(r)

    plan = match_plan(con)

    cells_by_team: dict = {tid: [] for tid in team_ids}
    for r in _rows(con, f"""
        SELECT u.team_id, u.map, u.side, {', '.join('u.' + f for f in CELL_FIELDS)},
               n.opening_rounds, n.opening_won
        FROM mart_utility_impact u JOIN ref_maps m ON m.map = u.map AND m.in_scope
        LEFT JOIN mart_what_next n ON (n.team_id, n.map, n.side, n.ability, n.zone)
                                    = (u.team_id, u.map, u.side, u.ability, u.zone)
        WHERE u.rounds_played >= ? AND u.rounds_with_cast >= ? AND u.games_played >= ?
        ORDER BY u.team_id, u.map, u.side, u.ability, u.zone""",
                   [MIN_CELL_ROUNDS_PLAYED, MIN_CELL_ROUNDS_WITH_CAST, MIN_GAMES]):
        if r["team_id"] in cells_by_team:
            cells_by_team[r["team_id"]].append(r)

    teams_dir = out / "teams"
    if teams_dir.exists():
        for old in teams_dir.glob("*.json"):
            old.unlink()

    OWN = {"Cloud9", "Cloud9 GC"}
    featured, featured_score = None, -1.0
    index_teams = []
    for t in teams:
        tid, name = t["team_id"], t["team_name"]
        index_teams.append({**t, "maps": team_maps[tid]})
        maps_out = {}
        for tm in team_maps[tid]:
            mp = tm["map"]
            # spawn casts (lineups and round-start buffs from spawn) are noise for scouting
            mcells = [c for c in cells_by_team[tid] if c["map"] == mp and not is_spawn(c["zone"])]
            sides = {s: {"cols": TEAM_CELL_FIELDS,
                         "rows": [[c[f] for f in TEAM_CELL_FIELDS] for c in mcells if c["side"] == s]}
                     for s in SIDES}
            insights = {s: {who: top_insights(mcells, name, mp, s, who=who) for who in ("them", "self")}
                        for s in SIDES}
            # how many headline cards each side has, so the app can open on a view that has some
            tm["headlines"] = {s: len(insights[s]["them"]) for s in SIDES}
            # featured landing view: main-VCT opponent with three cards, led by a set-up or a real league-wide effect,
            # on a view where every section of the board has something to show
            if name not in OWN and t.get("circuit") == "VCT":
                for sd in SIDES:
                    cards = insights[sd]["them"]
                    if cards and cards[0]["worth"]["effect"] in ("helps", "hurts", "setup") and len(cards) == 3 \
                            and tm["rounds"] >= FEATURED_MIN_ROUNDS and is_full(plan.get((tid, mp), {}), sd):
                        sc = score({**next(c for c in mcells if c["side"] == sd and c["ability"] == cards[0]["ability"]
                                           and c["zone"] == cards[0]["zone"])})
                        if sc > featured_score:
                            featured, featured_score = {"team_id": tid, "map": mp, "side": sd}, sc
            maps_out[mp] = {"rounds": tm["rounds"], "attack_rounds": tm["attack_rounds"],
                            "defense_rounds": tm["defense_rounds"], "sides": sides, "insights": insights,
                            **plan.get((tid, mp), {})}
        doc = {"team_id": tid, "team_name": name, "maps": maps_out}
        _assert_no_forbidden(doc, f"teams/{tid}.json")
        written.append(_write_json(teams_dir / f"{tid}.json", doc))

    index = {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "evidence": {"series": ev[0], "games": ev[1], "rounds": ev[2]},
        "maps": maps,
        "abilities": abilities,
        "teams": index_teams,
        "featured": featured,
    }
    _assert_no_forbidden(index, "index.json")
    written.append(_write_json(out / "index.json", index))

    league: dict = {}
    for r in _rows(con, f"""
        SELECT u.map, u.side, u.ability, u.zone, any_value(u.agent) AS agent,
               any_value(u.league_impact) AS league_impact,
               any_value(u.league_impact_se) AS league_impact_se,
               any_value(u.league_rounds_with_cast) AS league_rounds_with_cast,
               any_value(u.league_usage_rate) AS league_usage_rate,
               any_value(u.league_impact_confidence) AS league_impact_confidence
        FROM mart_utility_impact u JOIN ref_maps m ON m.map = u.map AND m.in_scope
        WHERE u.zone <> 'ALL'
        GROUP BY u.map, u.side, u.ability, u.zone
        ORDER BY u.map, u.side, u.ability, u.zone"""):
        league.setdefault(r["map"], {}).setdefault(r["side"], []).append(
            {f: r[f] for f in LEAGUE_FIELDS})
    _assert_no_forbidden(league, "league.json")
    # one file per map so the app only fetches the map in view
    if (out / "league.json").exists():
        (out / "league.json").unlink()
    for mp, sides in league.items():
        written.append(_write_json(out / "league" / f"{mp}.json", sides))

    card = scorecard(con)
    _assert_no_forbidden(card, "scorecard.json")
    written.append(_write_json(out / "scorecard.json", card))

    src_index = assets_dir / "maps_index.json"
    if src_index.exists():
        shutil.copyfile(src_index, out / "maps.json")
        written.append(out / "maps.json")
    for mp in in_scope_maps:
        png = assets_dir / f"{mp}.png"
        if png.exists():
            dst = out / "minimaps" / f"{mp}.png"
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(png, dst)
            written.append(dst)

    total_bytes = sum(p.stat().st_size for p in written)
    return {"teams": len(teams), "files": len(written), "mb": total_bytes / 1e6}


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--db", default=str(DEFAULT_DB))
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--min-team-rounds", type=int, default=100)
    args = ap.parse_args(argv)
    con = duckdb.connect(args.db, read_only=True)
    try:
        s = export(con, pathlib.Path(args.out), args.min_team_rounds)
    finally:
        con.close()
    print(f"export: {s['teams']} teams, {s['files']} files, {s['mb']:.2f} MB -> {args.out}")


if __name__ == "__main__":
    main()
