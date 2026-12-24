"""The drill-down must list exactly the rounds the marts count (synthetic data)."""
import pathlib

import duckdb
import pytest

from export.local_rounds import plain_name, rounds

MODELS = pathlib.Path(__file__).resolve().parent.parent / "models"


@pytest.fixture
def con():
    c = duckdb.connect()
    c.execute("""
        CREATE TABLE dim_games AS SELECT * FROM (VALUES
            ('g1', 'lotus', TIMESTAMP '2025-02-01 10:00'), ('g2', 'lotus', TIMESTAMP '2025-08-01 10:00')) t(game_id, map, started_at);
        CREATE TABLE dim_game_teams AS SELECT * FROM (VALUES
            ('g1', 'T', 'Us', 2), ('g1', 'O', 'MIBR (1)', 1), ('g2', 'T', 'Us', 0), ('g2', 'O', 'Other', 1))
            t(game_id, team_id, team_name, score);
        CREATE TABLE dim_rounds AS SELECT game_id, round_num, s AS started_at, s + INTERVAL 30 SECOND AS live_at,
            CASE WHEN round_num = 3 THEN s + INTERVAL 70 SECOND END AS plant_at
            FROM (VALUES ('g1', 1, TIMESTAMP '2025-02-01 10:00:00'), ('g1', 2, TIMESTAMP '2025-02-01 10:02:00'),
                         ('g1', 3, TIMESTAMP '2025-02-01 10:04:00'), ('g2', 2, TIMESTAMP '2025-08-01 10:02:00')) t(game_id, round_num, s);
        CREATE TABLE fct_team_rounds AS SELECT * FROM (VALUES
            ('T', 'g1', 1, true), ('T', 'g1', 2, false), ('T', 'g1', 3, true), ('T', 'g2', 2, false)) t(team_id, game_id, round_num, won);
        CREATE TABLE fct_team_round_agents AS SELECT team_id, game_id, round_num, 'defender' AS side, 'omen' AS agent FROM fct_team_rounds;
        CREATE TABLE fct_round_ability AS SELECT 'T' AS team_id, 'lotus' AS map, 'defender' AS side, 'dark-cover' AS ability, *
            FROM (VALUES ('A Tree', 'g1', 1, -4.0), ('A Tree', 'g1', 3, 55.0), ('A Tree', 'g2', 2, 12.34), ('Rare', 'g1', 1, 1.0))
            t(zone, game_id, round_num, first_cast_s);
        CREATE TABLE fct_kills AS SELECT *, 'player-killed-player' AS type FROM (VALUES
            ('g1', 1, 'O', 'T', 9.0), ('g1', 1, 'T', 'O', 5.0), ('g1', 3, 'O', 'T', 50.0), ('g1', 3, 'O', 'T', 60.0))
            t(game_id, round_num, killer_team_id, victim_team_id, round_time_s);
        CREATE TABLE mart_utility_impact AS SELECT team_id, map, side, ability, zone, CASE zone WHEN 'Rare' THEN 1 ELSE 5 END AS rounds_with_cast
            FROM fct_round_ability GROUP BY ALL;
        CREATE TABLE mart_combos (team_id VARCHAR, map VARCHAR, side VARCHAR, parts VARCHAR[], delays DOUBLE[], k INT, n INT,
                                  games_used INT, league DOUBLE, forecast DOUBLE, first_s DOUBLE);""")
    c.execute((MODELS / "85_what_next.sql").read_text())
    return c


def test_rounds_newest_game_first_with_times(con):
    m = rounds(con)["T"]["lotus"]
    assert [g["opponent"] for g in m["games"]] == ["Other", "MIBR"]
    assert m["games"][1]["score"] == [2, 1]
    # game, round, seconds after barriers, after the plant (planted 40 s after barriers in round 3)
    assert m["defender"]["habits"] == {"dark-cover|A Tree": [
        [1, 1, -4.0, False, 1, 5.0, True, None],      # setup, then our first blood
        [1, 3, 55.0, True, -1, 60.0, False, 40.0],    # first blood was before the skill, they got the next one
        [0, 2, 12.3, False, 0, None, True, None]]}
    assert m["defender"]["agents"]["omen"] == {1: [1, 2, 3], 0: [2]}


def test_score_before_each_round_and_unknown_when_a_round_is_missing(con):
    r = rounds(con)["T"]["lotus"]["rounds"]
    assert r[1] == [[1, 0, 0, True, 30], [2, 1, 0, False, 150], [3, 1, 1, True, 270]]
    assert r[0] == [[2, None, None, False, 30]]  # round 1 is missing from the feed


def test_plain_name():
    assert plain_name("MIBR (1)") == "MIBR"
    assert plain_name("Team (GC) X") == "Team (GC) X"


def test_opening_counts_only_rounds_before_first_blood(con):
    rows = con.execute("SELECT opening_rounds, opening_won FROM mart_what_next WHERE zone = 'A Tree'").fetchall()
    assert rows == [(1, 1)]


def test_combos_are_ordered_by_time_and_repeats_are_dropped(con):
    team, map_ = con.execute("SELECT DISTINCT team_id, map FROM mart_utility_impact WHERE team_id = 'T'").fetchone()
    a, b, c = "breach|flashpoint|A Lobby", "omen|dark-cover|A Lobby", "sova|recon-bolt|A Main"
    con.executemany("INSERT INTO mart_combos VALUES (?, ?, 'defender', ?, ?, ?, 20, 3, 0.1, ?, 0.3)", [
        (team, map_, [a, b], [0.2, 0.0], 9, 0.5), (team, map_, [a, b, c], [0.2, 0.0, 1.0], 7, 0.3), (team, map_, [b, c], [0.0, 1.0], 8, 0.4)])
    combos = rounds(con)[team][map_]["defender"]["combos"]
    assert [x["rounds"] for x in combos] == [9, 8]
    assert combos[0]["parts"] == [["omen", "dark-cover", "A Lobby", 0.0], ["breach", "flashpoint", "A Lobby", 0.2]]
