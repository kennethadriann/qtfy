"""Unit tests for analysis/coach_backtest.py and analysis/habit_backtest.py.

All data is synthetic, built in an in-memory DuckDB; no licensed data is read and main() is never run.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta

import duckdb
import numpy as np
import pytest

from analysis.coach_backtest import MIN_TEST, MIN_TRAIN, cells, pooled, slope
from analysis.habit_backtest import SPLITS, build


# ---------------------------------------------------------------- slope()

def test_slope_exact_on_known_line():
    rng = np.random.default_rng(1)
    x = np.arange(10, dtype=float)
    w = rng.uniform(0.5, 5.0, size=10)
    assert slope(x, 2.0 * x + 1.0, w) == pytest.approx(2.0)
    assert slope(x, -0.5 * x + 3.0, w) == pytest.approx(-0.5)


def test_slope_is_weighted_least_squares():
    x = np.array([0.0, 1.0, 2.0, 3.0])
    y = np.array([0.0, 1.0, 1.0, 5.0])
    w = np.array([1.0, 1.0, 1.0, 10.0])
    # hand: weighted means x = 33/13, y = 4; Sxy = sum w(x-mx)(y-my) = 21, Sxx = 1898/169 -> 273/146
    assert slope(x, y, w) == pytest.approx(273 / 146)
    assert slope(x, y, w) == pytest.approx(np.polyfit(x, y, 1, w=np.sqrt(w))[0])
    assert slope(x, y, w) != pytest.approx(slope(x, y, np.ones(4)))


def test_slope_near_zero_on_unrelated_data():
    rng = np.random.default_rng(0)
    x, y = rng.normal(size=20000), rng.normal(size=20000)
    w = rng.uniform(1, 10, size=20000)
    assert abs(slope(x, y, w)) < 0.03


def test_slope_nan_on_constant_x():
    y, w = np.array([1.0, 2.0, 3.0]), np.array([1.0, 2.0, 3.0])
    assert math.isnan(slope(np.full(3, 0.3), y, w))
    # x only varies where the weight is 0 -> weighted x is constant
    assert math.isnan(slope(np.array([0.3, 0.3, 9.0]), y, np.array([1.0, 2.0, 0.0])))


# ---------------------------------------------------------------- cells()

# team -> map, train games [(rounds, ones)], test games [(rounds, ones)]
CELL_DATA = {
    "A": ("ascent", [(10, 5)] * 3, [(5, 2)] * 2),
    "B": ("ascent", [(10, 2)] * 3, [(5, 1)] * 2),
    "C": ("ascent", [(10, 3)] * 3, [(5, 0)] * 2),
    "D": ("bind", [(7, 3), (6, 3), (6, 3)], [(5, 1), (5, 1)]),     # 19 train rounds -> dropped
    "E": ("bind", [(10, 4)] * 3, [(5, 2), (4, 2)]),                 # 9 test rounds -> dropped
    "F": ("bind", [(7, 1), (7, 2), (6, 3)], [(5, 3), (5, 1)]),     # exactly 20 / 10 -> kept
}


@pytest.fixture
def metric_con():
    con = duckdb.connect(":memory:")
    con.execute("CREATE TABLE m (game_id VARCHAR, team VARCHAR, map VARCHAR, sub VARCHAR, y DOUBLE)")
    con.execute("CREATE TABLE split (team VARCHAR, game_id VARCHAR, train BOOLEAN)")
    for team, (mp, train, test) in CELL_DATA.items():
        for i, (rounds, ones, is_train) in enumerate([(*g, True) for g in train] + [(*g, False) for g in test]):
            gid = f"{team}{i}"
            con.execute("INSERT INTO split VALUES (?, ?, ?)", [team, gid, is_train])
            con.executemany("INSERT INTO m VALUES (?, ?, ?, '', ?)",
                            [[gid, team, mp, 1.0 if r < ones else 0.0] for r in range(rounds)])
    yield con
    con.close()


def test_cells_gaps_match_hand_computation(metric_con):
    c = cells(metric_con, "SELECT * FROM m")
    got = {t: (gt, gs, n) for t, gt, gs, n in zip(c["team"], c["g_train"], c["g_test"], c["n_test"])}
    expected = {
        # train: own mean - mean of the OTHER teams on the map; test likewise
        "A": (15 / 30 - 15 / 60, 4 / 10 - 2 / 20, 10),
        "B": (6 / 30 - 24 / 60, 2 / 10 - 4 / 20, 10),
        "C": (9 / 30 - 21 / 60, 0 / 10 - 6 / 20, 10),
        "F": (6 / 20 - 21 / 49, 4 / 10 - 6 / 19, 10),   # others on bind include the dropped D, E
    }
    assert set(got) == set(expected)
    for team, (gt, gs, n) in expected.items():
        assert got[team][0] == pytest.approx(gt), team
        assert got[team][1] == pytest.approx(gs), team
        assert got[team][2] == n


def test_cells_league_excludes_the_team_itself(metric_con):
    c = cells(metric_con, "SELECT * FROM m")
    a = list(c["team"]).index("A")
    with_self = 15 / 30 - (15 + 6 + 9) / 90
    assert c["g_train"][a] == pytest.approx(0.25)
    assert c["g_train"][a] != pytest.approx(with_self)


def test_cells_ignore_null_y(metric_con):
    before = cells(metric_con, "SELECT * FROM m")
    # NULL rows in every cell, train and test: counted as 0 they would change every gap and n_test
    metric_con.execute("INSERT INTO m SELECT game_id, team, map, sub, NULL FROM m")
    after = cells(metric_con, "SELECT * FROM m")
    for k in before:
        if k == "team":
            assert list(after[k]) == list(before[k])
        else:
            np.testing.assert_allclose(after[k], before[k])


def test_pooled_train_gaps_ignore_test_rows(metric_con):
    q = pooled("SELECT * FROM m")
    before = cells(metric_con, q)
    # change only test rows on bind: under a per-map mean over both halves this shifts every train gap
    metric_con.execute("""UPDATE m SET y = 1.0 WHERE map = 'bind'
        AND (team, game_id) IN (SELECT team, game_id FROM split WHERE NOT train)""")
    after = cells(metric_con, q)
    assert list(after["team"]) == list(before["team"])
    np.testing.assert_allclose(after["g_train"], before["g_train"])
    np.testing.assert_allclose(after["se"], before["se"])
    assert not np.allclose(after["g_test"], before["g_test"])
    cols = [d[0] for d in metric_con.execute(f"SELECT * FROM ({q}) LIMIT 0").description]
    assert cols == ["game_id", "team", "map", "sub", "y"]


def test_cells_drop_below_min_train_and_min_test(metric_con):
    assert (MIN_TRAIN, MIN_TEST) == (20, 10)
    teams = set(cells(metric_con, "SELECT * FROM m")["team"])
    assert "D" not in teams     # 19 train rounds
    assert "E" not in teams     # 9 test rounds
    assert "F" in teams         # exactly 20 / 10


# ---------------------------------------------------------------- build()

MAP, SIDE, AGENT, AB, ROUNDS = "ascent", "attacker", "sova", "recon", 5
BASE = [f"T{i}" for i in range(6)]          # 10 games -> 7 train (35 rounds), 3 test (15 rounds)
GAMES = {**{t: 10 for t in BASE}, "T6": 5}  # T6: 3 train (15 rounds), 2 test (10 rounds)
TRAIN_N, TEST_N = 6 * 35 + 15, 6 * 15 + 10  # league denominators: rounds with the agent


def zones(team: str, g: int, r: int, train: bool) -> list[str]:
    z = []
    if team == "T0" or (team in BASE and r == 1):
        z.append("A Main")                  # T0 every round (train and test), others 1 in 5
    if train:
        if team == "T1":
            z.append("B Main")              # train only
        if team == "T2" and r == 1:
            z.append("B Main")              # background caster (k = 7)
        if team == "T6":
            z.append("C Long")              # n = 15 < 20
        if team == "T0" and r == 1:
            z.append("C Long")              # background caster (k = 7)
        if team == "T2" and r == 1:
            z.append("Heaven")              # k = 7 < 8
        if team == "T3" and (r == 1 or (g == 0 and r == 2)):
            z.append("Market")              # k = 8, train only
        if team in BASE and team != "T3" and g == 0 and r == 3:
            z.append("Market")              # background casters (k = 1 each)
        if team == "T5":
            z.append("Lobby")               # only T5 ever casts it -> league_ship = its own rate
        if team == "T4" and (r == 1 or (r == 2 and g <= 5)):
            z.append("Mid")                 # k = 13, z between 1.5 and 2.5
        if team in BASE and team != "T4" and r == 1:
            z.append("Mid")
        if team == "T5" and (r == 1 or (r == 2 and g <= 1)):
            z.append("Garage")              # k = 9, z < 1.5
        if team in BASE and team != "T5" and r == 1:
            z.append("Garage")
    if team == "T0":
        z += ["Attacker Spawn", "Unknown"]  # never a claim
    return z


@pytest.fixture
def habit_con():
    con = duckdb.connect(":memory:")
    con.execute("CREATE TABLE dim_games (game_id VARCHAR, started_at TIMESTAMP)")
    con.execute("CREATE TABLE fct_team_rounds (team_id VARCHAR, game_id VARCHAR, round_num INT)")
    con.execute("CREATE TABLE fct_team_round_agents (team_id VARCHAR, game_id VARCHAR, round_num INT,"
                " map VARCHAR, side VARCHAR, agent VARCHAR)")
    con.execute("CREATE TABLE fct_round_ability (team_id VARCHAR, game_id VARCHAR, round_num INT, map VARCHAR,"
                " side VARCHAR, agent VARCHAR, ability VARCHAR, zone VARCHAR, casts INT)")
    t0 = datetime(2026, 1, 1)
    games, rounds, agents, casts = [], [], [], []
    for team, n_games in GAMES.items():
        for g in range(n_games):
            gid = f"{team}-g{g}"
            train = g / (n_games - 1) < 0.7
            games.append([gid, t0 + timedelta(days=g)])
            for r in range(1, ROUNDS + 1):
                rounds.append([team, gid, r])
                agents.append([team, gid, r, MAP, SIDE, AGENT])
                casts += [[team, gid, r, MAP, SIDE, AGENT, AB, z, 1] for z in zones(team, g, r, train)]
    con.executemany("INSERT INTO dim_games VALUES (?, ?)", games)
    con.executemany("INSERT INTO fct_team_rounds VALUES (?, ?, ?)", rounds)
    con.executemany("INSERT INTO fct_team_round_agents VALUES (?, ?, ?, ?, ?, ?)", agents)
    con.executemany("INSERT INTO fct_round_ability VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", casts)
    yield con
    con.close()


def rows(con, sql: str) -> dict[tuple, dict]:
    cur = con.execute(sql)
    cols = [d[0] for d in cur.description]
    return {(r["team_id"], r["zone"]): r for r in (dict(zip(cols, x)) for x in cur.fetchall())}


def shipped_label(n: int, z: float) -> str:
    """usage_edge_confidence of models/60_mart_utility.sql (claims are already above league, so z > 0)."""
    if n >= 20 and abs(z) >= 2.5:
        return "solid"
    if n >= 8 and abs(z) >= 1.5:
        return "maybe"
    return "too_few"


def z_of(k: int, n: int, league: float) -> float:
    return (k / n - league) / math.sqrt(league * (1 - league) / n + 1e-9)


def test_build_split_is_older_70_percent(habit_con):
    build(habit_con, SPLITS["newer"])
    got = dict(habit_con.execute("SELECT team_id, count(*) FILTER (WHERE train) FROM split GROUP BY 1").fetchall())
    assert got == {**{t: 7 for t in BASE}, "T6": 3}
    for team, gid, train in habit_con.execute("SELECT team_id, game_id, train FROM split").fetchall():
        g = int(gid.split("-g")[1])
        assert train == (g <= (2 if team == "T6" else 6)), gid


def test_build_persistent_habit_is_solid_and_holds(habit_con):
    build(habit_con, SPLITS["newer"])
    res = rows(habit_con, "SELECT * FROM res")
    r = res[("T0", "A Main")]
    assert r["n"] == 35 and r["k"] == 35 and r["games"] == 7
    assert r["rate"] == pytest.approx(1.0)
    assert r["league"] == pytest.approx((35 + 5 * 7) / TRAIN_N)
    assert r["league_ship"] == pytest.approx((35 + 5 * 7) / (6 * 35))
    assert r["z"] == pytest.approx(z_of(35, 35, (35 + 5 * 7) / (6 * 35)))
    assert r["lab"] == "solid"
    assert r["n2"] == 15
    assert r["rate2"] == pytest.approx(1.0)
    assert r["league2"] == pytest.approx((15 + 5 * 3) / TEST_N)


def test_build_train_only_habit_has_zero_test_rate(habit_con):
    build(habit_con, SPLITS["newer"])
    res = rows(habit_con, "SELECT * FROM res")
    for key in (("T1", "B Main"), ("T3", "Market")):
        assert key in res, key                      # not dropped by the LEFT JOIN
        assert res[key]["n2"] == 15
        assert res[key]["rate2"] == 0.0
        assert res[key]["league2"] == 0.0           # nobody cast it on test
    assert res[("T1", "B Main")]["lab"] == "solid"


def test_build_league_ship_excludes_teams_without_casts(habit_con):
    build(habit_con, SPLITS["newer"])
    claims = rows(habit_con, "SELECT * FROM claims")
    a = claims[("T0", "A Main")]
    assert a["league"] == pytest.approx(70 / TRAIN_N)          # T6 fielded the agent, never cast A Main
    assert a["league_ship"] == pytest.approx(70 / (6 * 35))   # ... so the shipped rate leaves T6 out
    # every claim matches lusage computed by hand from the casting teams only
    for (team, zone), c in claims.items():
        ks = habit_con.execute("""SELECT sum(k), sum(n) FROM used JOIN played USING (team_id, map, side, agent, train)
            WHERE train AND zone = ? AND k > 0""", [zone]).fetchone()
        assert c["league_ship"] == pytest.approx(ks[0] / ks[1]), zone
    # a zone only one team uses is never above its own league rate, though it beats the all-teams rate
    lobby = habit_con.execute("SELECT rate FROM lg WHERE train AND zone = 'Lobby'").fetchone()[0]
    assert lobby == pytest.approx(35 / TRAIN_N) and lobby < 1.0
    assert ("T5", "Lobby") not in claims


def test_build_labels_match_shipped_rule(habit_con):
    build(habit_con, SPLITS["newer"])
    claims = rows(habit_con, "SELECT * FROM claims")
    res = rows(habit_con, "SELECT * FROM res")
    # card rule of export/insights.py: above league and >= MIN_INSIGHT_ROUNDS_WITH_CAST (8) rounds with a cast
    assert all(c["k"] >= 8 and c["k"] <= c["n"] and c["rate"] > c["league_ship"] for c in claims.values())
    for c in claims.values():
        assert c["z"] == pytest.approx(z_of(c["k"], c["n"], c["league_ship"]))
    assert not any(z in ("Attacker Spawn", "Unknown") for _, z in claims)
    assert ("T2", "Heaven") not in claims            # k = 7
    assert ("T3", "Market") in claims                # k = 8
    for r in res.values():
        assert r["lab"] == shipped_label(r["n"], r["z"])
    assert {k: r["lab"] for k, r in res.items()} == {
        ("T0", "A Main"): "solid",
        ("T1", "B Main"): "solid",
        ("T3", "Market"): "solid",
        ("T6", "C Long"): "maybe",                   # z huge but n = 15 < 20
        ("T4", "Mid"): "maybe",                      # n = 35 but 1.5 <= z < 2.5
    }
    mid = res[("T4", "Mid")]
    assert mid["z"] == pytest.approx(z_of(13, 35, (13 + 5 * 7) / (6 * 35)))
    assert 1.5 <= mid["z"] < 2.5
    assert res[("T6", "C Long")]["z"] >= 2.5 and res[("T6", "C Long")]["n"] == 15
    garage = claims[("T5", "Garage")]                # a claim, but z < 1.5 -> no label, not in res
    assert garage["z"] == pytest.approx(z_of(9, 35, (9 + 5 * 7) / (6 * 35)))
    assert garage["z"] < 1.5 and ("T5", "Garage") not in res


@pytest.mark.parametrize("split", list(SPLITS))
def test_build_test_rows_do_not_leak_into_train(habit_con, split):
    order = SPLITS[split]
    build(habit_con, order)
    q_claims = "SELECT * EXCLUDE (train) FROM claims ORDER BY ALL"
    q_lg = "SELECT * FROM lg WHERE train ORDER BY ALL"
    claims0, lg0 = habit_con.execute(q_claims).fetchall(), habit_con.execute(q_lg).fetchall()
    res0 = habit_con.execute("SELECT * FROM res ORDER BY ALL").fetchall()
    test_games = "(SELECT team_id, game_id FROM split WHERE NOT train)"
    # rewrite the test half: drop every test cast, then every team casts everything on every test round
    habit_con.execute(f"DELETE FROM fct_round_ability WHERE (team_id, game_id) IN {test_games}")
    habit_con.execute(f"""INSERT INTO fct_round_ability
        SELECT a.team_id, a.game_id, a.round_num, a.map, a.side, a.agent, '{AB}', z.zone, 3
        FROM fct_team_round_agents a JOIN {test_games} s USING (team_id, game_id),
             (VALUES ('A Main'), ('B Main'), ('Heaven'), ('Mid'), ('Market')) z(zone)""")
    habit_con.execute(f"""INSERT INTO fct_team_round_agents
        SELECT team_id, game_id, round_num, map, side, 'jett' FROM fct_team_round_agents
        WHERE (team_id, game_id) IN {test_games}""")
    build(habit_con, order)
    assert habit_con.execute(q_claims).fetchall() == claims0
    assert habit_con.execute(q_lg).fetchall() == lg0
    assert habit_con.execute("SELECT * FROM res ORDER BY ALL").fetchall() != res0   # the test half did change
