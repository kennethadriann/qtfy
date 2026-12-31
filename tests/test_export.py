"""Unit tests for export/insights.py and export/run.py.

All data is synthetic, built in DuckDB with the mart's column layout; no licensed data is read.
"""
from __future__ import annotations

import json

import duckdb
import pytest

from export import insights, run
from export.insights import frequency_word, label, pct, pp, score, top_insights, usage_insight, when, worth

FORBIDDEN = {"event_id", "game_id", "round_num", "series_id", "player_id", "occurred_at"}


# ---------------------------------------------------------------- insights helpers

def test_label():
    assert label("dark-cover") == "Dark Cover"
    assert label("poison-cloud") == "Poison Cloud"
    assert label("kayo") == "KAY/O"
    assert label("KAYO") == "KAY/O"
    assert label("sova") == "Sova"
    assert label("shock-bolt") == "Shock Bolt"
    assert label("") == ""
    assert label(None) == ""


def test_pct_rounds_half_up():
    assert pct(0.125) == 13
    assert pct(0.135) == 14
    assert pct(0.005) == 1
    assert pct(0.004) == 0
    assert pct(0.0) == 0
    assert pct(1.0) == 100
    assert pct(0.333) == 33
    assert pct(None) is None


def test_pp_signed_one_decimal():
    assert pp(0.014) == "+1.4 pp"
    assert pp(-0.007) == "-0.7 pp"
    assert pp(0.0145) == "+1.5 pp"
    assert pp(-0.0145) == "-1.5 pp"
    assert pp(0.1) == "+10.0 pp"
    assert pp(0.0) == "+0.0 pp"
    assert pp(-0.0001) == "+0.0 pp"
    assert pp(None) is None


def cell(**kw) -> dict:
    base = dict(
        map="ascent", side="attacker", ability="dark-cover", agent="omen", zone="A Main",
        rounds_played=40, rounds_with_cast=20, casts=25, median_cast_s=14.6,
        usage_rate=0.5, usage_shrunk=0.45, league_usage_rate=0.2, usage_z=4.0,
        league_impact=0.014, league_impact_se=0.005, league_rounds_with_cast=300,
        impact=0.01, impact_ci_lo=-0.01, impact_ci_hi=0.03,
        win_rate_with=0.55, win_rate_without=0.45,
        usage_confidence="solid", usage_edge_confidence="solid",
        league_impact_confidence="solid", impact_confidence="maybe",
    )
    base.update(kw)
    return base


def test_frequency_words_thresholds():
    assert [frequency_word(x) for x in (0.6, 0.59, 0.35, 0.34, 0.15, 0.149, 0.0)] == [
        "almost always", "often", "often", "sometimes", "sometimes", "occasionally", "occasionally"]


def test_worth_none_when_small_or_uncertain():
    assert worth(0.009, 0.001)["effect"] == "none"          # under 1 pp
    assert worth(0.03, 0.02)["effect"] == "none"            # CI crosses zero
    assert worth(None, None)["effect"] == "unknown"
    assert worth(0.02, 0.005) == {"effect": "helps", "size": "slightly", "per_rounds": 50}
    assert worth(-0.04, 0.01) == {"effect": "hurts", "size": "clearly", "per_rounds": 25}
    assert worth(0.08, 0.01) == {"effect": "helps", "size": "strongly", "per_rounds": 13}


def test_card_habit_matters_action_with_real_effect():
    ins = usage_insight(cell(usage_rate=0.55, league_impact=0.03, league_impact_se=0.005), "Sentinels")
    assert ins["habit"] == ("Sentinels Omen often uses Dark Cover from A Main: 20 of the 40 attack rounds "
                            "they played Omen (55%), vs 20% for other Omen players.")
    assert ins["matters"] == ("League-wide, this clearly helps them (about 1 extra round won for every "
                              "33 rounds they use it).")
    assert ins["action"] == ("Expect Dark Cover from A Main, about 15 s into the round, and plan how you'll deny it."
                             .replace(", about", " about"))
    assert ins["confidence"] == "solid"
    assert "pp" not in ins["habit"] + ins["matters"] + ins["action"]


def test_never_expect_below_half_of_rounds():
    for rate in (0.49, 0.2, 0.1):
        ins = usage_insight(cell(usage_rate=rate, league_impact=0.03, league_impact_se=0.005), "T")
        assert not ins["action"].startswith("Expect"), (rate, ins["action"])
    assert usage_insight(cell(usage_rate=0.2, league_impact=0.03, league_impact_se=0.005), "T")["action"].startswith("Watch for")
    low = usage_insight(cell(usage_rate=0.1, league_usage_rate=0.03, league_impact=0.03, league_impact_se=0.005), "T")
    assert "occasionally uses Dark Cover from A Main (more than other teams do)" in low["habit"]
    assert low["action"].startswith("Rare, but worth a check")


def test_no_real_effect_says_so():
    ins = usage_insight(cell(usage_rate=0.4, league_impact=0.004, league_impact_se=0.003), "T")
    assert ins["matters"] == "League-wide, this makes no real difference to who wins the round."
    assert ins["action"] == "It doesn't swing rounds by itself. Use it to read where Omen is."
    assert ins["worth"]["effect"] == "none"


def test_effect_that_hurts_the_caster():
    ins = usage_insight(cell(usage_rate=0.4, league_impact=-0.03, league_impact_se=0.005), "T")
    assert "clearly hurts them (about 1 round lost for every 33 rounds they use it)" in ins["matters"]
    assert ins["action"] == "No need to play around it; this tends to cost them."


def test_self_scout_voice():
    ins = usage_insight(cell(usage_rate=0.4, league_impact=0.03, league_impact_se=0.005), "Cloud9", who="self")
    assert ins["habit"].startswith("Your Omen often uses Dark Cover from A Main: 20 of the 40 attack rounds you played Omen")
    assert "clearly helps you" in ins["matters"]
    assert ins["action"].startswith("It works, but it is readable")


def test_confidence_is_weaker_of_habit_and_worth():
    assert usage_insight(cell(league_impact=0.03, league_impact_se=0.005, league_impact_confidence="maybe"), "T")["confidence"] == "maybe"
    assert usage_insight(cell(usage_edge_confidence="maybe", league_impact=0.03, league_impact_se=0.005), "T")["confidence"] == "maybe"
    none_thin = usage_insight(cell(league_impact=0.0, league_impact_se=0.01, league_rounds_with_cast=80), "T")
    assert none_thin["confidence"] == "maybe"   # "no effect" claimed on only 80 league rounds


def test_kayo_label_in_card():
    ins = usage_insight(cell(agent="kay/o", ability="zero-point"), "T")
    assert ins["habit"].startswith("T KAY/O often uses Zero Point from A Main") or "KAY/O" in ins["habit"]


# ---------------------------------------------------------------- top_insights

def test_top_insights_filters_side_spawn_and_rollups():
    cells = [
        cell(zone="ALL", usage_z=9.0),                                   # rollup
        cell(zone="Attacker Spawn", ability="a0", usage_z=8.0),          # spawn: noise
        cell(zone="Z1", ability="a1", usage_edge_confidence="too_few"),   # not distinct
        cell(zone="Z2", ability="a2", usage_rate=0.1, usage_z=-5.0),      # under-use
        cell(zone="Z3", ability="a3", rounds_with_cast=7),                # too few casts
        cell(zone="Z4", ability="a4", map="bind"),                        # other map
        cell(zone="Z6", ability="a6", side="defender"),                   # other side
        cell(zone="Z5", ability="a5", usage_z=3.0),                       # the only keeper
    ]
    out = top_insights(cells, "T", "ascent", "attacker")
    assert [(i["ability"], i["zone"]) for i in out] == [("a5", "Z5")]
    assert out[0]["map"] == "ascent"


def test_top_insights_rank_real_effects_above_bigger_habits():
    cells = [
        cell(ability="big-habit", zone="A", usage_z=6.0, league_impact=0.002, league_impact_se=0.002),  # no effect
        cell(ability="matters", zone="B", usage_z=3.0, league_impact=0.04, league_impact_se=0.008),     # real effect
        cell(ability="matters", zone="C", usage_z=2.5, league_impact=0.04, league_impact_se=0.008),     # same ability
    ]
    out = top_insights(cells, "T", "ascent", "attacker")
    assert [(i["ability"], i["zone"]) for i in out] == [("matters", "B"), ("big-habit", "A")]
    assert score(cells[1]) > score(cells[0])


def test_top_insights_deterministic_tie_break():
    cells = [
        cell(ability="b", zone="Z", usage_z=3.0),
        cell(ability="a", zone="Y", usage_z=3.0),
        cell(ability="a", zone="X", usage_z=3.0),
    ]
    expected = [("a", "X"), ("b", "Z")]
    for perm in (cells, cells[::-1], [cells[1], cells[2], cells[0]]):
        assert [(i["ability"], i["zone"]) for i in top_insights(perm, "T", "ascent", "attacker")] == expected


# ---------------------------------------------------------------- run.export on synthetic DuckDB

MART_COLS = [
    ("team_id", "VARCHAR"), ("team_name", "VARCHAR"), ("map", "VARCHAR"), ("side", "VARCHAR"),
    ("ability", "VARCHAR"), ("agent", "VARCHAR"), ("zone", "VARCHAR"),
    ("rounds_played", "BIGINT"), ("games_played", "BIGINT"), ("rounds_with_cast", "BIGINT"), ("casts", "HUGEINT"),
    ("setup_share", "DOUBLE"), ("median_cast_s", "DOUBLE"),
    ("usage_rate", "DOUBLE"), ("forecast", "DOUBLE"), ("agent_recent", "BOOLEAN"), ("league_usage_rate", "DOUBLE"),
    ("usage_z", "DOUBLE"), ("league_impact", "DOUBLE"), ("league_impact_se", "DOUBLE"),
    ("league_rounds_with_cast", "BIGINT"), ("raw_impact", "DOUBLE"), ("raw_se", "DOUBLE"),
    ("impact", "DOUBLE"), ("impact_se", "DOUBLE"), ("shrink_weight", "DOUBLE"),
    ("impact_ci_lo", "DOUBLE"), ("impact_ci_hi", "DOUBLE"),
    ("win_rate_with", "DOUBLE"), ("win_rate_without", "DOUBLE"),
    ("usage_confidence", "VARCHAR"), ("usage_edge_confidence", "VARCHAR"),
    ("league_impact_confidence", "VARCHAR"), ("impact_confidence", "VARCHAR"),
]


def build_synthetic(con) -> None:
    con.execute("CREATE TABLE ref_maps (map VARCHAR, n_series BIGINT, n_rounds BIGINT, in_scope BOOLEAN)")
    con.execute("INSERT INTO ref_maps VALUES ('ascent', 30, 600, true), ('bind', 25, 500, true), "
                "('district', 3, 40, false)")
    con.execute("CREATE TABLE dim_teams (team_id VARCHAR, team_name VARCHAR)")
    con.execute("INSERT INTO dim_teams VALUES ('t1', 'Alpha'), ('t2', 'Bravo'), ('t3', 'Charlie')")
    con.execute("CREATE TABLE dim_team_context (team_id VARCHAR, circuit VARCHAR, region VARCHAR, events VARCHAR[])")
    con.execute("INSERT INTO dim_team_context VALUES ('t1', 'VCT', 'Americas', ['VCT Americas - Stage 1 2025']), "
                "('t2', 'Game Changers', 'North America', ['Game Changers NA - Split 1 2025'])")
    con.execute("CREATE TABLE ref_ability_agent (ability VARCHAR, agent VARCHAR, casts BIGINT)")
    con.execute("INSERT INTO ref_ability_agent VALUES ('dark-cover', 'omen', 500), "
                "('poison-cloud', 'viper', 400), ('zero-point', 'kayo', 300)")
    con.execute("CREATE TABLE fct_team_rounds (series_id VARCHAR, game_id VARCHAR, round_num INTEGER, "
                "team_id VARCHAR, side VARCHAR, won BOOLEAN, map VARCHAR)")
    rows = []
    # t1 vs t2: 6 games × 24 rounds; t3 plays only 1 game (24 rounds) vs t2.
    for g in range(7):
        mp = "ascent" if g % 2 == 0 else "bind"
        a, b = ("t3", "t2") if g == 6 else ("t1", "t2")
        for r in range(1, 25):
            sa = "attacker" if r <= 12 else "defender"
            sb = "defender" if sa == "attacker" else "attacker"
            won = (r + g) % 3 != 0
            rows.append((f"s{g // 2}", f"g{g}", r, a, sa, won, mp))
            rows.append((f"s{g // 2}", f"g{g}", r, b, sb, not won, mp))
    con.executemany("INSERT INTO fct_team_rounds VALUES (?, ?, ?, ?, ?, ?, ?)", rows)

    con.execute("CREATE TABLE mart_lineup AS SELECT 't1' AS team_id, 'ascent' AS map, [{'agent': 'omen', 'games': 3}] AS lineup, "
                "3 AS recent_games, true AS settled, 2025 AS season, false AS stale, ['breach'] AS dropped")
    con.execute("CREATE TABLE fct_trap_game AS SELECT 't1' AS team_id, 'ascent' AS map, 'A' AS area, 20 AS n, 12 AS k "
                "UNION ALL SELECT 't2', 'ascent', 'A', 40, 10")   # t1 is compared with t2 only, never with itself
    con.execute("CREATE TABLE mart_trap_areas AS SELECT 't1' AS team_id, 'ascent' AS map, 'A' AS area, 20 AS rounds, "
                "12 AS rounds_with_trap, 0.6 AS trap_rate, 2 AS games")
    con.execute("CREATE TABLE mart_stacks AS SELECT 't1' AS team_id, 'ascent' AS map, 'A' AS area, 40 AS rounds, 3 AS games, "
                "10 AS stacked, 2.0 AS avg_defenders UNION ALL SELECT 't2', 'bind', 'B', 40, 1, 10, 2.0 UNION ALL SELECT 't2', 'ascent', 'A', 40, 1, 20, 2.0")   # one game: left out
    con.execute("CREATE TABLE mart_stack_tells AS SELECT 't1' AS team_id, 'ascent' AS map, 'raze' AS agent, 'paint-shells' AS ability, "
                "'A Main' AS zone, 'A' AS area, 9 AS stacked, 12 AS rounds, 0.25 AS usual, 0.3 AS gap")
    con.execute("CREATE TABLE IF NOT EXISTS dim_callouts (map VARCHAR, zone VARCHAR, x DOUBLE, y DOUBLE)")
    con.execute("CREATE TABLE mart_scans (team_id VARCHAR, map VARCHAR, side VARCHAR, ability VARCHAR, zone VARCHAR, k INT, n INT, "
                "others DOUBLE, mean_aim DOUBLE, x DOUBLE, y DOUBLE)")
    con.execute("CREATE TABLE mart_plant_areas AS SELECT 't1' AS team_id, 'ascent' AS map, 'A' AS area, 9 AS plants "
                "UNION ALL SELECT 't2', 'bind', 'B', 1")   # no line-up row: must be skipped, not crash
    con.execute("CREATE TABLE mart_brief_calls AS SELECT * FROM (VALUES ('t1','g0','solid','right'), "
                "('t1','g0','maybe','wrong'), ('t1','g1','solid','not_tested')) t(team_id, game_id, confidence, outcome)")
    con.execute("CREATE TABLE fct_habit_forecast AS SELECT 0.42 AS forecast, 0.5 AS actual, 12 AS n, "
                "3 AS prior_games, 2 AS prior_games_used, 200 AS lg_n")
    con.execute("CREATE TABLE mart_what_next (team_id VARCHAR, map VARCHAR, side VARCHAR, ability VARCHAR, zone VARCHAR, "
                "opening_rounds INT, opening_won INT)")
    con.execute("CREATE TABLE mart_utility_impact (" + ", ".join(f"{c} {t}" for c, t in MART_COLS) + ")")
    names = [c for c, _ in MART_COLS]

    def m(**kw):
        d = dict(team_id="t1", team_name="Alpha", map="ascent", side="attacker", ability="dark-cover",
                 agent="omen", zone="A Main", rounds_played=36, games_played=3, rounds_with_cast=18, casts=22, median_cast_s=12.0,
                 usage_rate=0.5, forecast=0.4512345, agent_recent=True, setup_share=0.0, league_usage_rate=0.2, usage_z=4.123456789,
                 league_impact=0.0141234, league_impact_se=0.004, league_rounds_with_cast=320,
                 raw_impact=0.02, raw_se=0.01, impact=0.015, impact_se=0.008, shrink_weight=0.3,
                 impact_ci_lo=-0.001, impact_ci_hi=0.031, win_rate_with=0.6, win_rate_without=0.5,
                 usage_confidence="solid", usage_edge_confidence="solid",
                 league_impact_confidence="solid", impact_confidence="maybe")
        d.update(kw)
        return tuple(d[n] for n in names)

    mart = [
        m(),
        m(zone="ALL", rounds_with_cast=30, usage_rate=30 / 36),
        m(side="defender", ability="poison-cloud", agent="viper", zone="B Site", usage_z=3.0,
          league_impact_confidence="maybe"),
        m(zone="Tiny", rounds_with_cast=2),                     # dropped: rounds_with_cast < 3
        m(zone="Short", rounds_played=7, rounds_with_cast=5),   # dropped: rounds_played < 8
        m(zone="One game", games_played=1),                    # dropped: the agent was only played in one game
        m(map="district", zone="Out"),                          # dropped: map out of scope
        m(map="bind", ability="zero-point", agent="kayo", zone="Hookah", win_rate_without=None),
        m(team_id="t2", team_name="Bravo", zone="A Main", usage_rate=0.1, usage_z=-2.0,
          usage_edge_confidence="maybe"),
        m(team_id="t3", team_name="Charlie", zone="A Main"),
    ]
    con.executemany(f"INSERT INTO mart_utility_impact VALUES ({', '.join('?' * len(names))})", mart)


@pytest.fixture
def con():
    c = duckdb.connect()
    build_synthetic(c)
    yield c
    c.close()


def _scan_keys(obj, found: set) -> set:
    if isinstance(obj, dict):
        found.update(obj.keys())
        for v in obj.values():
            _scan_keys(v, found)
    elif isinstance(obj, list):
        for v in obj:
            _scan_keys(v, found)
    return found


def _load(p):
    return json.loads(p.read_text(encoding="utf-8"))


def test_export_writes_files_and_no_forbidden_keys(con, tmp_path):
    out = tmp_path / "data"
    s = run.export(con, out, min_team_rounds=100)
    assert s["teams"] == 2
    for rel in ("index.json", "league/ascent.json", "maps.json", "teams/t1.json", "teams/t2.json",
                "minimaps/ascent.png", "minimaps/bind.png"):
        assert (out / rel).exists(), rel
    assert not (out / "minimaps" / "district.png").exists()
    assert not (out / "teams" / "t3.json").exists()

    files = list(out.rglob("*.json"))
    assert len(files) >= 5
    for f in files:
        text = f.read_text(encoding="utf-8")
        keys = _scan_keys(json.loads(text), set())
        assert not (keys & FORBIDDEN), (f, keys & FORBIDDEN)
    # compact separators
    for name in ("league/ascent.json", "teams/t1.json"):
        text = (out / name).read_text(encoding="utf-8")
        assert '", "' not in text and '": ' not in text and "\n" not in text


def test_export_index_contents(con, tmp_path):
    out = tmp_path / "data"
    run.export(con, out, min_team_rounds=100)
    idx = _load(out / "index.json")
    assert idx["generated_at"].endswith("+00:00")
    assert idx["evidence"] == {"series": 4, "games": 7, "rounds": 7 * 24}
    assert idx["maps"] == [{"map": "ascent", "n_series": 30, "n_rounds": 600},
                           {"map": "bind", "n_series": 25, "n_rounds": 500}]
    assert idx["abilities"] == {"dark-cover": "omen", "poison-cloud": "viper", "zero-point": "kayo"}
    assert [t["team_id"] for t in idx["teams"]] == ["t2", "t1"]   # rounds desc: 168 > 144
    t1 = idx["teams"][1]
    assert t1["team_name"] == "Alpha" and t1["rounds"] == 144
    asc = next(m for m in t1["maps"] if m["map"] == "ascent")
    assert asc["rounds"] == 72 and asc["attack_rounds"] == 36 and asc["defense_rounds"] == 36
    assert 0 <= asc["win_rate"] <= 1


def _cells(side_block):
    """Columnar team cells -> list of dicts."""
    return [dict(zip(side_block["cols"], r)) for r in side_block["rows"]]


def test_export_team_file(con, tmp_path):
    out = tmp_path / "data"
    run.export(con, out, min_team_rounds=100)
    t1 = _load(out / "teams" / "t1.json")
    assert t1["team_id"] == "t1" and t1["team_name"] == "Alpha"
    assert set(t1["maps"]) == {"ascent", "bind"}
    asc = t1["maps"]["ascent"]
    assert asc["rounds"] == 72
    att_zones = sorted(c["zone"] for c in _cells(asc["sides"]["attacker"]))
    assert att_zones == ["A Main", "ALL"]
    assert [c["zone"] for c in _cells(asc["sides"]["defender"])] == ["B Site"]
    c = next(c for c in _cells(asc["sides"]["attacker"]) if c["zone"] == "A Main")
    assert set(c) == set(run.TEAM_CELL_FIELDS)
    assert c["usage_z"] == 4.1235 and "league_impact" not in c
    assert set(asc["insights"]) == {"attacker", "defender"}
    assert set(asc["insights"]["attacker"]) == {"them", "self"}
    assert [i["ability"] for i in asc["insights"]["attacker"]["them"]] == ["dark-cover"]
    assert [i["ability"] for i in asc["insights"]["defender"]["them"]] == ["poison-cloud"]
    assert asc["insights"]["attacker"]["them"][0]["habit"].startswith(
        "Alpha Omen often uses Dark Cover from A Main: 18 of the 36 attack rounds they played Omen")
    assert asc["insights"]["attacker"]["self"][0]["habit"].startswith("Your Omen often uses Dark Cover")
    assert asc["attack_rounds"] + asc["defense_rounds"] == asc["rounds"]
    bind = _cells(t1["maps"]["bind"]["sides"]["attacker"])[0]
    assert bind["win_rate_without"] is None and bind["agent"] == "kayo"

    league = {f.stem: _load(f) for f in (out / "league").glob("*.json")}
    assert set(league) == {"ascent", "bind"}
    asc_att = league["ascent"]["attacker"]
    keys = [(r["ability"], r["zone"]) for r in asc_att]
    assert len(keys) == len(set(keys))
    assert ("dark-cover", "ALL") not in keys and ("dark-cover", "A Main") in keys
    assert set(asc_att[0]) == set(run.LEAGUE_FIELDS)


def test_export_min_team_rounds_filter(con, tmp_path):
    out = tmp_path / "low"
    assert run.export(con, out, min_team_rounds=1)["teams"] == 3
    assert (out / "teams" / "t3.json").exists()
    high = tmp_path / "high"
    assert run.export(con, high, min_team_rounds=150)["teams"] == 1
    assert [t["team_id"] for t in _load(high / "index.json")["teams"]] == ["t2"]
    assert sorted(p.name for p in (high / "teams").glob("*.json")) == ["t2.json"]
    # re-export into the same dir drops stale team files
    run.export(con, out, min_team_rounds=150)
    assert sorted(p.name for p in (out / "teams").glob("*.json")) == ["t2.json"]


def test_cli_main(tmp_path, capsys):
    db = tmp_path / "synthetic.duckdb"
    c = duckdb.connect(str(db))
    build_synthetic(c)
    c.close()
    out = tmp_path / "cli"
    run.main(["--db", str(db), "--out", str(out), "--min-team-rounds", "150"])
    line = capsys.readouterr().out.strip()
    assert "\n" not in line and "1 teams" in line and "MB" in line
    assert (out / "teams" / "t2.json").exists()


def test_index_teams_carry_circuit_and_region(con, tmp_path):
    out = tmp_path / "data"
    run.export(con, out, min_team_rounds=1)
    teams = {t["team_id"]: t for t in _load(out / "index.json")["teams"]}
    assert (teams["t1"]["circuit"], teams["t1"]["region"]) == ("VCT", "Americas")
    assert (teams["t2"]["circuit"], teams["t2"]["region"]) == ("Game Changers", "North America")
    assert teams["t1"]["events"] == ["VCT Americas - Stage 1 2025"]
    if "t3" in teams:  # no context row -> safe defaults
        assert (teams["t3"]["circuit"], teams["t3"]["region"], teams["t3"]["events"]) == ("VCT", "International", [])


def test_movement_ability_never_implies_a_destination():
    """Shrouded Step: the data has the start point only (user-reported wording issue)."""
    c = cell(map="sunset", ability="shrouded-step", zone="A Lobby", rounds_played=36, rounds_with_cast=9,
             usage_rate=0.25, league_usage_rate=0.065, median_cast_s=1.6, league_impact=0.001, league_impact_se=0.01)
    ins = usage_insight(c, "Paper Rex")
    assert ins["habit"] == ("Paper Rex Omen sometimes starts Shrouded Step from A Lobby: 9 of the 36 attack rounds "
                            "they played Omen (25%), vs 7% for other Omen players. Where they end up is not in the data.")
    assert ins["action"] == "It doesn't swing rounds by itself. Use it to read where Omen is."
    assert ins["evidence"]["movement"] is True and ins["evidence"]["median_cast_s"] == 1.6


def test_timing_phrase_and_missing_timing():
    assert when(None) == "" and when(3.2) == "right as barriers drop" and when(41.4) == "about 41 s into the round"
    ins = usage_insight(cell(usage_rate=0.55, median_cast_s=None, league_impact=0.03, league_impact_se=0.005), "T")
    assert ins["action"] == "Expect Dark Cover from A Main, and plan how you'll deny it."


def test_kayo_slug_label():
    assert label("kay/o") == "KAY/O"


# ---------------------------------------------------------------- set-ups, plan, scorecard

def test_setup_is_never_priced_and_confidence_is_the_habit_only():
    c = cell(ability="trapwire", agent="cypher", side="defender", setup_share=0.9, median_cast_s=-12.0,
             league_impact=0.05, league_impact_se=0.001, league_impact_confidence="too_few", forecast=0.6)
    ins = usage_insight(c, "T")
    assert ins["worth"]["effect"] == "setup" and ins["confidence"] == "solid"
    assert ins["matters"] == "This is set before the round starts, so its value can't be measured round by round."
    assert ins["action"] == "Expect Trapwire from A Main to be in place when the round starts. Plan your attack around it."
    assert when(-12.0) == "before barriers drop"


def test_expect_uses_the_forecast_not_the_raw_rate():
    c = cell(usage_rate=0.7, forecast=0.45, league_impact=0.03, league_impact_se=0.005)
    assert usage_insight(c, "T")["action"].startswith("Watch for")


def test_export_match_plan_and_scorecard(con, tmp_path):
    run.export(con, tmp_path, min_team_rounds=100)
    asc = _load(tmp_path / "teams" / "t1.json")["maps"]["ascent"]
    assert asc["form"]["dropped"] == ["breach"]
    assert asc["traps"] == [{"area": "A", "games": 2, "rounds": 20, "rounds_with_trap": 12, "rate": 0.6, "league_rate": 0.25}]
    assert asc["stacks"]["sites"][0]["league_rate"] == 0.5   # t2 only
    assert asc["stacks"]["tells"][0]["forecast"] == pytest.approx(0.55)
    assert asc["plants"] == [{"area": "A", "plants": 9}]
    assert "last_played" not in asc["form"]
    assert "plants" not in _load(tmp_path / "teams" / "t2.json")["maps"]["bind"]
    sc = _load(tmp_path / "scorecard.json")
    assert sc["briefs"] == 2 and sc["labels"]["solid"] == {"tested": 1, "right": 1, "not_tested": 1}


def test_aimed_at_picks_the_callout_on_the_line_and_never_one_behind():
    from export.run import aimed_at
    spots = [("A Site", 3000, 100), ("A Main", 2000, 390), ("B Site", -3000, 0), ("Close", 300, 0)]
    assert aimed_at(spots, 0, 0, 0) == "A Site"
    assert aimed_at(spots, 0, 0, 180) == "B Site"
    assert aimed_at(spots, 0, 0, 90) is None


def test_setup_advice_fits_the_side_they_play():
    base = {"ability": "trapwire", "agent": "cypher", "zone": "A Main", "usage_rate": 0.7, "forecast": 0.7}
    w = {"effect": "setup"}
    text = lambda **k: insights._action({**base, **k}, w, "them")
    assert text(side="defender").endswith("Plan your attack around it.")
    assert text(side="attacker").endswith("Plan your defense around it.")
    assert "commit" not in text(side="attacker", forecast=0.3)
    assert text(side="defender", ability="gatecrash", forecast=0.3) == "Look for Gatecrash from A Main before you commit."


def test_display_names_drop_feed_numbers_and_stay_unique():
    t = lambda i, n, c, s=2026: {"team_id": i, "team_name": n, "circuit": c, "last_season": s}
    names = run.display_names([t("1", "MIBR (1)", "VCT"), t("2", "Echo", "VCT"), t("3", "Echo (2)", "Game Changers"),
                               t("4", "Gold", "Game Changers", 2025), t("5", "Gold", "Game Changers", 2026)])
    assert names == {"1": "MIBR", "2": "Echo", "3": "Echo (Game Changers)", "4": "Gold (2025)", "5": "Gold (2026)"}


def test_nothing_published_rests_on_one_game(con, tmp_path):
    run.export(con, tmp_path, min_team_rounds=1)
    maps = {t["team_id"]: [m["map"] for m in t["maps"]] for t in _load(tmp_path / "index.json")["teams"]}
    assert maps["t3"] == []                                   # one game on one map
    assert sorted(maps["t1"]) == ["ascent", "bind"]           # three games on each
    assert _load(tmp_path / "teams" / "t3.json")["maps"] == {}
    assert "One game" not in (tmp_path / "teams" / "t1.json").read_text()
