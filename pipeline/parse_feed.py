"""Stream one GRID VALORANT series feed into flat staging rows.

One pass, line by line (files are 50-150x larger decompressed). No raw JSON is kept:
only the fields the data model needs, so the local DB stays small.

Rules from the starter repo (AGENTS.md / README):
- `sequenceNumber` restarts at each `grid-started-feed` -> `session` counter.
- Partial `seriesState` holds only what the event touched; but every in-game event carries
  all 10 players' positions + money/loadout, and full states arrive at round boundaries.
- `series-!started-game` rolls back an abandoned game: its id goes to `rollbacks` and is
  filtered downstream (the rollback arrives *after* that game's events).
"""
from __future__ import annotations

import json
from datetime import datetime
from typing import Any, Iterator

try:
    from compression import zstd  # Python 3.14+
except ImportError:  # pragma: no cover
    import zstandard as zstd  # type: ignore


def read_jsonl_zst(path) -> Iterator[dict]:
    with zstd.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


def ts(s: str | None) -> datetime | None:
    return datetime.fromisoformat(s.replace("Z", "+00:00")) if s else None


def _g(d: Any, *keys, default=None):
    for k in keys:
        if not isinstance(d, dict):
            return default
        d = d.get(k)
    return default if d is None else d


# Phases within a round
BUY, LIVE, POST = "buy", "live", "post"


class SeriesParser:
    def __init__(self, series_id: str):
        self.sid = series_id
        self.session = 0
        self.game_id: str | None = None
        self.round_num: int | None = None
        self.phase: str | None = None
        self.alive: dict[str, bool] = {}
        self.player_team: dict[str, str] = {}
        self.last_full: dict | None = None
        self.rows: dict[str, list[dict]] = {
            k: [] for k in ("events", "positions", "rounds", "round_players", "games", "rollbacks")
        }
        self._round: dict | None = None

    # ---------- helpers ----------
    def _game_state(self, ss: dict) -> dict | None:
        games = ss.get("games") or []
        if not games:
            return None
        if self.game_id:
            for g in games:
                if g.get("id") == self.game_id:
                    return g
        return games[-1]

    def _close_round(self):
        if self._round:
            self.rows["rounds"].append(self._round)
        self._round = None

    def _snapshot_round_players(self, g: dict, at: datetime, kind: str):
        for t in g.get("teams") or []:
            for p in t.get("players") or []:
                self.player_team[p["id"]] = t["id"]
                self.rows["round_players"].append({
                    "series_id": self.sid, "session": self.session, "game_id": g["id"],
                    "round_num": self.round_num, "snapshot": kind, "at": at,
                    "team_id": t["id"], "team_side": t.get("side"),
                    "player_id": p["id"], "player_name": p.get("name"),
                    "agent": _g(p, "character", "id"),
                    "money": p.get("money"), "loadout_value": p.get("loadoutValue"),
                    "armor": p.get("currentArmor"), "alive": p.get("alive"),
                })

    # ---------- main ----------
    def feed(self, env: dict):
        occurred = ts(env.get("occurredAt"))
        for idx, e in enumerate(env.get("events") or []):
            self._event(env, occurred, idx, e)

    def _event(self, env, occurred, idx, e):
        etype = e["type"]
        actor, target = e.get("actor") or {}, e.get("target") or {}
        ss = e.get("seriesState") or {}
        full = bool(e.get("includesFullState"))

        if etype == "grid-started-feed":
            self.session += 1
            self.game_id = self.round_num = self.phase = None
        if self.session == 0:
            self.session = 1

        if etype == "series-started-game":
            self._close_round()
            self.game_id = target.get("id") or self.game_id
            self.round_num, self.phase = None, None
        elif etype == "series-!started-game":
            self.rows["rollbacks"].append(
                {"series_id": self.sid, "session": self.session, "game_id": target.get("id")})

        g = self._game_state(ss)
        if g and not self.game_id:
            self.game_id = g.get("id")

        if etype == "game-started-round":
            self._close_round()
            self.round_num = _g(target, "state", "sequenceNumber")
            self.phase = BUY
            self.alive = {}
            self._round = {
                "series_id": self.sid, "session": self.session, "game_id": self.game_id,
                "round_num": self.round_num, "started_at": occurred, "live_at": None,
                "won_at": None, "ended_at": None, "winner_team_id": None, "win_type": None,
                "plant_at": None,
            }
            if g:
                self._snapshot_round_players(g, occurred, "round_start")
        elif etype == "round-ended-freezetime":
            self.phase = LIVE
            if self._round:
                self._round["live_at"] = occurred
            if g:
                self._snapshot_round_players(g, occurred, "live_start")
        elif etype == "team-won-round":
            self.phase = POST
            if self._round:
                self._round["won_at"] = occurred
                self._round["winner_team_id"] = actor.get("id")
                self._round["win_type"] = _g(actor, "stateDelta", "round", "winType")
        elif etype == "game-ended-round":
            if self._round:
                self._round["ended_at"] = occurred
        elif etype == "player-completed-plantBomb" and self._round and not self._round["plant_at"]:
            self._round["plant_at"] = occurred

        if full and ss.get("games"):  # grid-ended-feed carries an empty full state
            self.last_full = ss

        # ----- per-event row -----
        a_state, t_state = actor.get("state") or {}, target.get("state") or {}
        a_delta_round = _g(actor, "stateDelta", "round", default={})
        ability = damage_source = kill_weapon = None
        damage_amount = None
        if etype == "player-used-ability":
            ability = target.get("id")
        if etype in ("player-damaged-player", "player-teamdamaged-player", "player-selfdamaged-player"):
            srcs = a_delta_round.get("damageDealtSources") or []
            if srcs:
                damage_source = _g(srcs[0], "source", "name")
            damage_amount = a_delta_round.get("damageDealt")
        if etype in ("player-killed-player", "player-teamkilled-player"):
            wk = a_delta_round.get("weaponKills") or {}
            kill_weapon = next(iter(wk), None)

        # alive tracking (partial states omit `alive`; deltas carry it)
        for side in (actor, target):
            if side.get("type") == "player":
                alive = _g(side, "stateDelta", "round", "alive")
                if alive is None:
                    alive = _g(side, "stateDelta", "game", "alive")
                if alive is not None:
                    self.alive[side["id"]] = bool(alive)

        clock = (g or {}).get("clock") or {}
        a_pos = _g(a_state, "game", "position")
        t_pos = _g(t_state, "game", "position")
        self.rows["events"].append({
            "series_id": self.sid, "session": self.session, "env_seq": env.get("sequenceNumber"),
            "ev_idx": idx, "event_id": e.get("id"), "occurred_at": occurred, "type": etype,
            "game_id": self.game_id, "round_num": self.round_num, "phase": self.phase,
            "full_state": full,
            "actor_type": actor.get("type"), "actor_id": actor.get("id"),
            "actor_team_id": a_state.get("teamId") if actor.get("type") == "player" else actor.get("id") if actor.get("type") == "team" else None,
            "actor_side": a_state.get("side"),
            "target_type": target.get("type"), "target_id": target.get("id"),
            "target_team_id": t_state.get("teamId") if target.get("type") == "player" else None,
            "target_side": t_state.get("side"),
            "ability": ability, "damage_source": damage_source, "damage_amount": damage_amount,
            "kill_weapon": kill_weapon,
            "actor_x": _g(a_pos, "x"), "actor_y": _g(a_pos, "y"),
            "target_x": _g(t_pos, "x"), "target_y": _g(t_pos, "y"),
            "clock_seconds": clock.get("currentSeconds"), "clock_backwards": clock.get("ticksBackwards"),
        })

        # ----- positions of all players at this event (in-round only) -----
        if g and self.round_num is not None and etype.startswith(("player-", "game-set", "round-", "team-won-round")):
            for t in g.get("teams") or []:
                for p in t.get("players") or []:
                    pos = p.get("position")
                    if not pos:
                        continue
                    pid = p["id"]
                    alive = p.get("alive")
                    if alive is None:
                        alive = self.alive.get(pid, True)
                    self.rows["positions"].append({
                        "series_id": self.sid, "event_id": e.get("id"), "game_id": self.game_id,
                        "round_num": self.round_num, "occurred_at": occurred,
                        "player_id": pid, "team_id": t.get("id"),
                        "x": pos.get("x"), "y": pos.get("y"), "alive": bool(alive),
                        "money": p.get("money"), "loadout_value": p.get("loadoutValue"),
                    })

        if etype == "grid-ended-feed":
            self._close_round()
            self._emit_games()

    def _emit_games(self):
        ss = self.last_full or {}
        for g in ss.get("games") or []:
            teams = g.get("teams") or []
            for t in teams:
                self.rows["games"].append({
                    "series_id": self.sid, "session": self.session, "game_id": g["id"],
                    "game_number": g.get("sequenceNumber"), "map": _g(g, "map", "name"),
                    "patch": _g(g, "titleVersion", "name"), "started_at": ts(g.get("startedAt")),
                    "finished": g.get("finished"), "series_valid": ss.get("valid"),
                    "team_id": t["id"], "team_name": t.get("name"), "final_side": t.get("side"),
                    "score": t.get("score"), "won": t.get("won"),
                })
        self.last_full = None

    def finish(self) -> dict[str, list[dict]]:
        self._close_round()
        if self.last_full:  # feed without grid-ended-feed
            self._emit_games()
        return self.rows


def parse_series(series_id: str, path) -> dict[str, list[dict]]:
    p = SeriesParser(series_id)
    for env in read_jsonl_zst(path):
        p.feed(env)
    return p.finish()


def parse_supplement(path) -> list[dict]:
    out = []
    for c in read_jsonl_zst(path):
        ip = c.get("interpolated") or {}
        pos, view, vel = ip.get("position") or {}, ip.get("view") or {}, ip.get("velocity") or {}
        out.append({
            "series_id": c.get("series_id"), "game_id": c.get("game_id"),
            "grid_event_id": c.get("grid_event_id"), "in_grid": c.get("in_grid"),
            "occurred_at": ts(c.get("occurred_at")), "player_id": c.get("player_id"),
            "ability": c.get("ability"), "slot": c.get("slot"),
            "charges_consumed": c.get("charges_consumed"), "quality": c.get("quality"),
            "x": pos.get("x"), "y": pos.get("y"), "z": pos.get("z"),
            "view_x": view.get("x"), "view_y": view.get("y"), "view_z": view.get("z"),
            "vel_x": vel.get("x"), "vel_y": vel.get("y"), "vel_z": vel.get("z"),
        })
    return out
