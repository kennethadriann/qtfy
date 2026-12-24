"""Forecast SQL on a tiny synthetic DB: strictly earlier games, no NULL-as-always bug, calibrated labels."""
import json
import re

import duckdb
import pytest

from analysis.key_moments import leverage, map_win
from pipeline.config import MODELS_DIR, ROOT


@pytest.fixture
def con():
    c = duckdb.connect()
    mart = (MODELS_DIR / "60_mart_utility.sql").read_text()
    for m in re.findall(r"CREATE OR REPLACE MACRO.*?;", mart, re.S):
        c.execute(m)
    c.execute("CREATE TABLE dim_games AS SELECT 'g' || i AS game_id, TIMESTAMPTZ '2025-01-01' + INTERVAL (i) DAY AS started_at "
              "FROM range(6) t(i)")
    # team x plays omen every game (12 rounds) and does the habit in every round until game 5, when it never does;
    # team y plays omen too and never does it.
    c.execute("CREATE TABLE fct_team_round_agents AS SELECT t.team AS team_id, 'g' || i AS game_id, r AS round_num, "
              "'haven' AS map, 'defender' AS side, true AS won, 'omen' AS agent "
              "FROM (VALUES ('x'), ('y')) t(team), range(6) g(i), range(12) q(r)")
    c.execute("CREATE TABLE fct_round_ability AS SELECT team_id, game_id, round_num, map, side, 'dark-cover' AS ability, "
              "'A Site' AS zone, agent, 1 AS casts, 0 AS setup_casts FROM fct_team_round_agents "
              "WHERE team_id = 'x' AND game_id <> 'g5'")
    c.execute((MODELS_DIR / "70_forecast.sql").read_text())
    return c


def test_forecast_uses_only_earlier_games(con):
    rows = con.execute("SELECT game_id, prior_n, prior_k, lg_n, forecast FROM fct_habit_forecast "
                       "WHERE team_id = 'x' ORDER BY started_at").fetchall()
    assert [r[1] for r in rows] == [0, 12, 24, 36, 48, 60]
    assert rows[5][2] == 60                      # game 5 itself (0 of 12) is not in its own history
    assert rows[5][3] == 60                      # league = the other team's earlier rounds only
    assert rows[5][4] == pytest.approx(60 / 90)  # (60 + 30 * 0) / (60 + 30)


def test_unused_round_counts_as_zero_not_always(con):
    assert con.execute("SELECT n, k FROM fct_habit_game WHERE team_id = 'x' AND game_id = 'g5'").fetchone() == (12, 0)


def test_call_is_wrong_when_the_match_looks_like_every_other_team(con):
    # The brief needs 100 league rounds before it speaks, so lower that bar for the tiny fixture.
    sql = (MODELS_DIR / "70_forecast.sql").read_text().replace("lg_n >= 100", "lg_n >= 12")
    con.execute(sql)
    got = dict(con.execute("SELECT game_id, outcome FROM mart_brief_calls WHERE team_id = 'x'").fetchall())
    assert got["g4"] == "right" and got["g5"] == "wrong"


def test_label_needs_a_recent_agent_and_two_games(con):
    q = lambda *a: con.execute("SELECT habit_label(?, ?, ?, ?, ?)", a).fetchone()[0]
    assert q(0.6, 0.2, 5, 5, True) == "solid"
    assert q(0.35, 0.2, 5, 4, True) == "maybe"
    assert q(0.6, 0.2, 5, 5, False) == "too_few"
    assert q(0.6, 0.2, 1, 1, True) == "too_few"


def test_corrected_callouts_are_in_place():
    maps = {m["slug"]: m for m in json.loads((ROOT / "assets/maps/maps_index.json").read_text())}
    site = next(c for c in maps["sunset"]["callouts"] if (c["super"], c["region"]) == ("B", "Site"))
    m = maps["sunset"]
    assert site["y"] * m["xMultiplier"] + m["xScalarToAdd"] == pytest.approx(150 / 900, abs=1e-3)
    assert site["x"] * m["yMultiplier"] + m["yScalarToAdd"] == pytest.approx(385 / 900, abs=1e-3)


def test_map_leverage():
    assert map_win(13, 5) == 1 and map_win(5, 13) == 0 and map_win(12, 12) == 0.5
    assert map_win(14, 11) == 1                  # rounds recorded after the map was decided
    assert leverage(12, 12) == pytest.approx(0.5) and leverage(12, 11) == pytest.approx(0.5)
    assert leverage(0, 0) < leverage(10, 10)
