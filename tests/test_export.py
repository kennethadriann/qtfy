"""Unit tests for export/insights.py and export/run.py.

All data is synthetic, built in DuckDB with the mart's column layout; no licensed data is read.
"""
from __future__ import annotations

import json

import duckdb
import pytest

from export import run
from export.insights import CONF, label, pct, pp, top_insights, usage_insight, when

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


def test_usage_insight_attacker_with_league_clause():
    ins = usage_insight(cell(), "Sentinels")
    assert ins["text"] == (
        "Sentinels Omen uses Dark Cover from A Main in 20/40 attack rounds (50%), "
        "vs 20% for other Omen players. League-wide, that cast is worth +1.4 pp of round win probability.")
    assert ins["advice"] == "Expect Dark Cover from A Main, usually about 15 s into the round; plan to play around it."
    assert ins["confidence"] == "solid" and ins["badge"] == CONF["solid"] == "🟢"
    ev = ins["evidence"]
    assert ev["rounds_with_cast"] == 20 and ev["rounds_played"] == 40 and ev["casts"] == 25
    assert ev["league_impact_ci"] == pytest.approx([0.014 - 1.96 * 0.005, 0.014 + 1.96 * 0.005])
    assert ev["league_rounds_with_cast"] == 300
    assert (ins["map"], ins["side"], ins["ability"], ins["agent"], ins["zone"]) == (
        "ascent", "attacker", "dark-cover", "omen", "A Main")


def test_usage_insight_attacker_without_league_clause():
    ins = usage_insight(cell(league_impact_confidence="maybe"), "Sentinels")
    assert ins["text"] == (
        "Sentinels Omen uses Dark Cover from A Main in 20/40 attack rounds (50%), "
        "vs 20% for other Omen players.")


def test_usage_insight_defender_both_variants():
    c = cell(side="defender", ability="poison-cloud", agent="viper", zone="B Site",
             rounds_played=30, rounds_with_cast=12, usage_rate=0.4, league_usage_rate=0.125,
             league_impact=-0.007, usage_edge_confidence="maybe")
    ins = usage_insight(c, "FNATIC")
    assert ins["text"] == (
        "FNATIC Viper uses Poison Cloud from B Site in 12/30 defense rounds (40%), "
        "vs 13% for other Viper players. League-wide, that cast is worth -0.7 pp of round win probability.")
    assert ins["advice"] == "Expect Poison Cloud from B Site, usually about 15 s into the round."
    assert ins["badge"] == "🟡"
    ins2 = usage_insight({**c, "league_impact_confidence": "too_few"}, "FNATIC")
    assert ins2["text"] == (
        "FNATIC Viper uses Poison Cloud from B Site in 12/30 defense rounds (40%), "
        "vs 13% for other Viper players.")


def test_usage_insight_kayo_label():
    ins = usage_insight(cell(agent="kayo", ability="zero-point", league_impact_confidence="maybe"), "T")
    assert ins["text"].startswith("T KAY/O uses Zero Point from A Main")
    assert ins["text"].endswith("for other KAY/O players.")


# ---------------------------------------------------------------- top_insights

def test_top_insights_filters():
    cells = [
        cell(zone="ALL", usage_z=9.0),                                   # rollup
        cell(zone="Z1", ability="a1", usage_edge_confidence="maybe"),     # not solid
        cell(zone="Z2", ability="a2", usage_rate=0.1, usage_z=-5.0),      # under-use
        cell(zone="Z3", ability="a3", rounds_with_cast=7),                # too few casts
        cell(zone="Z4", ability="a4", map="bind"),                        # other map
        cell(zone="Z5", ability="a5", usage_z=3.0),                       # the only keeper
    ]
    out = top_insights(cells, "T", "ascent")
    assert [(i["ability"], i["zone"]) for i in out] == [("a5", "Z5")]
    assert out[0]["map"] == "ascent"


def test_top_insights_scoring_and_one_per_ability_side():
    cells = [
        cell(ability="smoke", zone="A", usage_z=3.0, league_impact_confidence="solid"),   # 4.5
        cell(ability="smoke", zone="B", usage_z=4.0, league_impact_confidence="maybe"),   # 4.0, same key
        cell(ability="smoke", zone="C", side="defender", usage_z=2.6,
             league_impact_confidence="maybe"),                                           # 2.6
        cell(ability="flash", zone="A", usage_z=4.2, league_impact_confidence="maybe"),   # 4.2
        cell(ability="wall", zone="Mid", usage_z=2.7, league_impact_confidence="maybe"),  # 2.7
    ]
    out = top_insights(cells, "T", "ascent")
    assert [(i["ability"], i["side"], i["zone"]) for i in out] == [
        ("smoke", "attacker", "A"), ("flash", "attacker", "A"), ("wall", "attacker", "Mid")]
    out5 = top_insights(cells, "T", "ascent", n=5)
    assert [(i["ability"], i["side"], i["zone"]) for i in out5] == [
        ("smoke", "attacker", "A"), ("flash", "attacker", "A"),
        ("wall", "attacker", "Mid"), ("smoke", "defender", "C")]


def test_top_insights_deterministic_tie_break():
    cells = [
        cell(ability="b", zone="Z", usage_z=3.0, league_impact_confidence="maybe"),
        cell(ability="a", zone="Y", usage_z=3.0, league_impact_confidence="maybe"),
        cell(ability="a", zone="X", usage_z=3.0, league_impact_confidence="maybe"),
    ]
    expected = [("a", "X"), ("b", "Z")]
    for perm in (cells, cells[::-1], [cells[1], cells[2], cells[0]]):
        assert [(i["ability"], i["zone"]) for i in top_insights(perm, "T", "ascent")] == expected


# ---------------------------------------------------------------- run.export on synthetic DuckDB

MART_COLS = [
    ("team_id", "VARCHAR"), ("team_name", "VARCHAR"), ("map", "VARCHAR"), ("side", "VARCHAR"),
    ("ability", "VARCHAR"), ("agent", "VARCHAR"), ("zone", "VARCHAR"),
    ("rounds_played", "BIGINT"), ("rounds_with_cast", "BIGINT"), ("casts", "HUGEINT"),
    ("median_cast_s", "DOUBLE"),
    ("usage_rate", "DOUBLE"), ("usage_shrunk", "DOUBLE"), ("league_usage_rate", "DOUBLE"),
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

    con.execute("CREATE TABLE mart_utility_impact (" + ", ".join(f"{c} {t}" for c, t in MART_COLS) + ")")
    names = [c for c, _ in MART_COLS]

    def m(**kw):
        d = dict(team_id="t1", team_name="Alpha", map="ascent", side="attacker", ability="dark-cover",
                 agent="omen", zone="A Main", rounds_played=36, rounds_with_cast=18, casts=22, median_cast_s=12.0,
                 usage_rate=0.5, usage_shrunk=0.4512345, league_usage_rate=0.2, usage_z=4.123456789,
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
    assert [(i["ability"], i["side"]) for i in asc["insights"]] == [
        ("dark-cover", "attacker"), ("poison-cloud", "defender")]
    assert asc["insights"][0]["text"].startswith("Alpha Omen uses Dark Cover from A Main in 18/36 attack")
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
             usage_rate=0.25, league_usage_rate=0.065, median_cast_s=1.6, league_impact_confidence="maybe")
    ins = usage_insight(c, "Paper Rex")
    assert ins["text"] == ("Paper Rex Omen starts Shrouded Step from A Lobby in 9/36 attack rounds (25%), "
                           "vs 7% for other Omen players.")
    assert ins["advice"] == ("Expect Omen to move out of A Lobby, usually right as barriers drop. "
                             "Where they end up is not in the data.")
    assert ins["evidence"]["movement"] is True and ins["evidence"]["median_cast_s"] == 1.6


def test_timing_phrase_and_missing_timing():
    assert when(None) == "" and when(3.2) == "right as barriers drop" and when(41.4) == "about 41 s into the round"
    ins = usage_insight(cell(median_cast_s=None), "Sentinels")
    assert ins["advice"] == "Expect Dark Cover from A Main; plan to play around it."


def test_kayo_slug_label():
    assert label("kay/o") == "KAY/O"
