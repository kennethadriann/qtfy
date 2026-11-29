"""Unit tests for pipeline/parse_feed.py.

All fixtures are synthetic and written to pytest's tmp_path; no licensed data is read.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

from compression import zstd

from pipeline.parse_feed import parse_series, parse_supplement

SID = "series-1"
GAME = "game-1"
T1, T2 = "team-a", "team-b"


# ---------- synthetic fixture helpers ----------
def write_jsonl_zst(path, records: list[dict]):
    with zstd.open(path, "wt") as f:
        for r in records:
            f.write(json.dumps(r) + "\n")
    return path


def at(sec: int) -> str:
    return f"2026-01-01T00:{sec // 60:02d}:{sec % 60:02d}.000Z"


def dt(sec: int) -> datetime:
    return datetime(2026, 1, 1, 0, sec // 60, sec % 60, tzinfo=timezone.utc)


def player(pid: str, x: float = 0.0, y: float = 0.0) -> dict:
    return {"id": pid, "name": pid.upper(), "position": {"x": x, "y": y},
            "money": 800, "loadoutValue": 1000, "character": {"id": "jett"}}


def game_state(game_id: str = GAME, **extra) -> dict:
    g = {"id": game_id,
         "teams": [{"id": T1, "name": "A", "side": "attacker",
                    "players": [player("p1", 1, 2), player("p2", 3, 4)]},
                   {"id": T2, "name": "B", "side": "defender",
                    "players": [player("p3", 5, 6), player("p4", 7, 8)]}]}
    g.update(extra)
    return {"games": [g]}


def event(etype: str, actor: dict | None = None, target: dict | None = None,
          series_state: dict | None = None, full: bool = False, eid: str | None = None) -> dict:
    return {"id": eid or f"ev-{etype}", "type": etype,
            "actor": actor or {"type": "series", "id": SID, "state": {}, "stateDelta": {}},
            "action": etype.split("-")[1] if "-" in etype else etype,
            "target": target or {"type": "series", "id": SID, "state": {}},
            "seriesState": series_state if series_state is not None else {},
            "includesFullState": full}


class Feed:
    """Builds envelopes with increasing time and per-session sequence numbers."""

    def __init__(self):
        self.envs: list[dict] = []
        self.sec = 0
        self.seq = 0

    def add(self, *events: dict) -> int:
        if events and events[0]["type"] == "grid-started-feed":
            self.seq = 0
        self.sec += 1
        self.seq += 1
        self.envs.append({"id": f"env-{len(self.envs)}", "occurredAt": at(self.sec),
                          "seriesId": SID, "sequenceNumber": self.seq, "events": list(events)})
        return self.sec

    def parse(self, tmp_path):
        return parse_series(SID, write_jsonl_zst(tmp_path / "feed.jsonl.zst", self.envs))


def start_round(n: int) -> dict:
    return event("game-started-round", target={"type": "round", "id": f"r{n}",
                                               "state": {"sequenceNumber": n}},
                 series_state=game_state(), full=True, eid=f"start-r{n}")


def team_won(team: str, win_type: str = "opponentEliminated", eid: str = "won") -> dict:
    return event("team-won-round",
                 actor={"type": "team", "id": team, "state": {},
                        "stateDelta": {"round": {"won": True, "winType": win_type}}},
                 series_state=game_state(), eid=eid)


def player_actor(pid: str, delta_round: dict | None = None) -> dict:
    return {"type": "player", "id": pid, "state": {"teamId": T1},
            "stateDelta": {"round": delta_round or {}}}


# ---------- tests ----------
def test_session_increments_on_each_grid_started_feed(tmp_path):
    f = Feed()
    f.add(event("grid-started-feed", eid="s1"))
    f.add(event("series-started-game", target={"type": "game", "id": GAME}, eid="g1"))
    f.add(event("grid-started-feed", eid="s2"))
    f.add(event("series-started-game", target={"type": "game", "id": GAME}, eid="g2"))
    rows = f.parse(tmp_path)

    by_id = {r["event_id"]: r for r in rows["events"]}
    assert by_id["s1"]["session"] == 1
    assert by_id["g1"]["session"] == 1
    assert by_id["s2"]["session"] == 2
    assert by_id["g2"]["session"] == 2
    assert by_id["s2"]["env_seq"] == 1  # sequenceNumber restarted with the new session


def test_round_num_and_phase_transitions(tmp_path):
    f = Feed()
    f.add(event("grid-started-feed"))
    f.add(event("series-started-game", target={"type": "game", "id": GAME}))
    f.add(start_round(3))
    f.add(event("round-ended-freezetime", series_state=game_state(), eid="freeze"))
    f.add(team_won(T1))
    rows = f.parse(tmp_path)

    by_id = {r["event_id"]: r for r in rows["events"]}
    assert by_id["start-r3"]["round_num"] == 3
    assert by_id["start-r3"]["phase"] == "buy"
    assert by_id["freeze"]["round_num"] == 3
    assert by_id["freeze"]["phase"] == "live"
    assert by_id["won"]["round_num"] == 3
    assert by_id["won"]["phase"] == "post"


def test_team_won_round_and_plant_at_in_rounds(tmp_path):
    f = Feed()
    f.add(event("grid-started-feed"))
    f.add(event("series-started-game", target={"type": "game", "id": GAME}))
    f.add(start_round(1))
    f.add(event("round-ended-freezetime", series_state=game_state()))
    plant1 = f.add(event("player-completed-plantBomb", actor=player_actor("p1"),
                         series_state=game_state(), eid="plant1"))
    f.add(event("player-completed-plantBomb", actor=player_actor("p2"),
                series_state=game_state(), eid="plant2"))
    won = f.add(team_won(T2, "bombDefused"))
    rows = f.parse(tmp_path)

    assert len(rows["rounds"]) == 1
    r = rows["rounds"][0]
    assert r["round_num"] == 1
    assert r["game_id"] == GAME
    assert r["winner_team_id"] == T2
    assert r["win_type"] == "bombDefused"
    assert r["won_at"] == dt(won)
    assert r["plant_at"] == dt(plant1)


def test_alive_tracking_within_round_and_reset(tmp_path):
    f = Feed()
    f.add(event("grid-started-feed"))
    f.add(event("series-started-game", target={"type": "game", "id": GAME}))
    f.add(start_round(1))
    f.add(event("round-ended-freezetime", series_state=game_state(), eid="freeze"))
    f.add(event("player-killed-player",
                actor=player_actor("p1", {"kills": 1, "weaponKills": {"vandal": 1}}),
                target={"type": "player", "id": "p3", "state": {"teamId": T2},
                        "stateDelta": {"round": {"alive": False}}},
                series_state=game_state(), eid="kill"))
    f.add(event("player-moved", actor=player_actor("p1"),
                series_state=game_state(), eid="after-kill"))
    f.add(team_won(T1))
    f.add(start_round(2))
    f.add(event("round-ended-freezetime", series_state=game_state(), eid="freeze-r2"))
    rows = f.parse(tmp_path)

    def alive(eid, pid):
        [r] = [p for p in rows["positions"] if p["event_id"] == eid and p["player_id"] == pid]
        return r["alive"]

    assert alive("freeze", "p3") is True
    assert alive("kill", "p3") is False
    assert alive("after-kill", "p3") is False
    assert alive("won", "p3") is False
    assert alive("after-kill", "p1") is True
    # reset after the next game-started-round
    assert alive("freeze-r2", "p3") is True
    kill_row = next(r for r in rows["events"] if r["event_id"] == "kill")
    assert kill_row["kill_weapon"] == "vandal"


def test_games_from_last_full_state_not_wiped_by_empty_end_state(tmp_path):
    f = Feed()
    f.add(event("grid-started-feed"))
    f.add(event("series-started-game", target={"type": "game", "id": GAME},
                series_state={**game_state(sequenceNumber=1, map={"name": "ascent"}),
                              "valid": True}, full=True))
    final = game_state(sequenceNumber=1, map={"name": "ascent"}, finished=True,
                       titleVersion={"name": "9.01"}, startedAt=at(2))
    final["games"][0]["teams"][0].update(score=13, won=True)
    final["games"][0]["teams"][1].update(score=7, won=False)
    final["valid"] = True
    f.add(event("series-ended-game", series_state=final, full=True))
    f.add(event("grid-ended-feed", series_state={}, full=True))
    rows = f.parse(tmp_path)

    games = {g["team_id"]: g for g in rows["games"]}
    assert set(games) == {T1, T2}
    a = games[T1]
    assert a["game_id"] == GAME
    assert a["game_number"] == 1
    assert a["map"] == "ascent"
    assert a["patch"] == "9.01"
    assert a["finished"] is True
    assert a["series_valid"] is True
    assert a["score"] == 13 and a["won"] is True
    assert games[T2]["score"] == 7 and games[T2]["won"] is False
    assert a["started_at"] == dt(2)


def test_rollback_game_id_recorded(tmp_path):
    f = Feed()
    f.add(event("grid-started-feed"))
    f.add(event("series-started-game", target={"type": "game", "id": "game-abandoned"}))
    f.add(event("series-!started-game", target={"type": "game", "id": "game-abandoned"}))
    rows = f.parse(tmp_path)

    assert rows["rollbacks"] == [{"series_id": SID, "session": 1, "game_id": "game-abandoned"}]


def test_player_damaged_player_source_and_amount(tmp_path):
    f = Feed()
    f.add(event("grid-started-feed"))
    f.add(event("series-started-game", target={"type": "game", "id": GAME}))
    f.add(start_round(1))
    f.add(event("player-damaged-player",
                actor=player_actor("p1", {"damageDealt": 42,
                                          "damageDealtSources": [
                                              {"source": {"id": "w1", "name": "vandal"}},
                                              {"source": {"id": "w2", "name": "ghost"}}]}),
                target={"type": "player", "id": "p3", "state": {"teamId": T2}},
                series_state=game_state(), eid="dmg"))
    rows = f.parse(tmp_path)

    r = next(r for r in rows["events"] if r["event_id"] == "dmg")
    assert r["damage_source"] == "vandal"
    assert r["damage_amount"] == 42
    assert r["actor_id"] == "p1" and r["target_id"] == "p3"


def test_parse_supplement_flattens_vectors(tmp_path):
    rec = {"series_id": SID, "game_id": GAME, "grid_event_id": "ev-9", "in_grid": False,
           "occurred_at": at(5), "player_id": "p1", "ability": "Updraft", "slot": "ability1",
           "charges_consumed": 1, "quality": "interpolated",
           "interpolated": {"position": {"x": 1.0, "y": 2.0, "z": 3.0},
                            "view": {"x": 0.1, "y": 0.2, "z": 0.3},
                            "velocity": {"x": 10.0, "y": 20.0, "z": 30.0}}}
    rows = parse_supplement(write_jsonl_zst(tmp_path / "supp.jsonl.zst", [rec]))

    assert len(rows) == 1
    r = rows[0]
    assert (r["x"], r["y"], r["z"]) == (1.0, 2.0, 3.0)
    assert (r["view_x"], r["view_y"], r["view_z"]) == (0.1, 0.2, 0.3)
    assert (r["vel_x"], r["vel_y"], r["vel_z"]) == (10.0, 20.0, 30.0)
    assert r["in_grid"] is False
    assert r["quality"] == "interpolated"
    assert r["occurred_at"] == dt(5)
    assert r["grid_event_id"] == "ev-9"
