"""Unit tests for pipeline/winprob.py.

All data is synthetic, built in an in-memory DuckDB; no licensed data is read.
"""
from __future__ import annotations

import json

import duckdb
import numpy as np
import pyarrow as pa
import pytest

from pipeline.winprob import BASE_FEATURES, feature_matrix, fit_main, train

MAPS = ["ascent", "bind", "haven"]
N_SERIES, ROUNDS_PER_SERIES, EVENTS_PER_ROUND = 60, 5, 10


def synthetic_rows(seed: int = 0) -> pa.Table:
    """~3000 rows across 60 series; att_won ~ logistic(alive_diff, post_plant)."""
    rng = np.random.default_rng(seed)
    rows: dict[str, list] = {k: [] for k in (
        "series_id", "game_id", "round_num", "event_id", "map", "att_alive", "def_alive",
        "alive_diff", "att_alive_loadout", "def_alive_loadout", "round_time_s",
        "post_plant", "since_plant_s", "att_won")}
    for s in range(N_SERIES):
        game = f"g{s}"
        mp = MAPS[s % len(MAPS)] if s % 10 else "unknown_map"
        for r in range(1, ROUNDS_PER_SERIES + 1):
            att, dfn = 5, 5
            plant_t = rng.uniform(30, 80) if rng.random() < 0.5 else None
            for e in range(EVENTS_PER_ROUND):
                t = 5.0 + 9.0 * e + rng.uniform(0, 3)
                if e and rng.random() < 0.6:
                    if rng.random() < 0.5 and att > 1:
                        att -= 1
                    elif dfn > 1:
                        dfn -= 1
                pp = plant_t is not None and t >= plant_t
                logit = 0.9 * (att - dfn) + 0.8 * pp - 0.2
                rows["series_id"].append(f"s{s}")
                rows["game_id"].append(game)
                rows["round_num"].append(r)
                rows["event_id"].append(f"e-{s}-{r}-{e}")
                rows["map"].append(mp)
                rows["att_alive"].append(att)
                rows["def_alive"].append(dfn)
                rows["alive_diff"].append(att - dfn)
                rows["att_alive_loadout"].append(int(att * rng.uniform(2000, 4500)))
                rows["def_alive_loadout"].append(int(dfn * rng.uniform(2000, 4500)))
                rows["round_time_s"].append(t)
                rows["post_plant"].append(pp)
                rows["since_plant_s"].append(t - plant_t if pp else None)
                rows["att_won"].append(bool(rng.random() < 1 / (1 + np.exp(-logit))))
    return pa.table(rows)


@pytest.fixture(scope="module")
def rows() -> pa.Table:
    return synthetic_rows()


@pytest.fixture(scope="module")
def trained(rows, tmp_path_factory):
    con = duckdb.connect()
    con.register("_src", rows)
    con.execute("CREATE TABLE fct_round_state AS SELECT * FROM _src")
    con.unregister("_src")
    path = tmp_path_factory.mktemp("wp") / "winprob_metrics.json"
    m = train(con, MAPS, path)
    yield con, m, path
    con.close()


def test_feature_matrix_shape_names_and_unknown_map(rows):
    X, names = feature_matrix(rows, MAPS)
    assert X.dtype == np.float64
    assert X.shape == (rows.num_rows, len(BASE_FEATURES) + len(MAPS))
    assert names == BASE_FEATURES + [f"map_{m}" for m in MAPS]
    _, names2 = feature_matrix(rows.slice(0, 7), MAPS)
    assert names2 == names

    one_hot = X[:, len(BASE_FEATURES):]
    maps = np.array(rows.column("map").to_pylist())
    assert (one_hot[maps == "unknown_map"] == 0).all()
    assert (one_hot[maps != "unknown_map"].sum(axis=1) == 1).all()
    i = names.index("since_plant_s")
    pp = X[:, names.index("post_plant")]
    assert (X[pp == 0, i] == 0).all()
    assert np.allclose(X[:, names.index("att_alive_loadout_k")],
                       np.array(rows.column("att_alive_loadout").to_pylist()) / 1000)


def test_train_metrics_both_models(trained):
    _, m, _ = trained
    for k in ("baseline", "main"):
        r = m["holdout"][k]
        assert set(r) >= {"log_loss", "brier", "roc_auc", "ece", "n_rows", "n_series"}
        assert r["n_rows"] > 0 and r["n_series"] == 12
        assert 0 <= r["ece"] <= 1 and r["roc_auc"] > 0.6
    assert m["holdout"]["main"]["log_loss"] <= m["holdout"]["baseline"]["log_loss"] + 0.02
    cal = m["calibration_main"]
    assert [c["bin"] for c in cal] == list(range(10))
    assert sum(c["n"] for c in cal) == m["holdout"]["main"]["n_rows"]


def test_fct_winprob_rows_range_folds(trained, rows):
    con, _, _ = trained
    n, n_distinct, lo, hi, folds = con.execute(
        "SELECT count(*), count(DISTINCT event_id), min(p_att), max(p_att), "
        "count(DISTINCT fold) FROM fct_winprob").fetchone()
    assert n == n_distinct == rows.num_rows
    assert 0 < lo and hi < 1
    assert folds == 5
    missing = con.execute("SELECT count(*) FROM fct_round_state s ANTI JOIN fct_winprob w "
                          "USING (event_id)").fetchone()[0]
    assert missing == 0
    types = dict(con.execute("SELECT column_name, data_type FROM information_schema.columns "
                             "WHERE table_name = 'fct_winprob'").fetchall())
    assert types == {"event_id": "VARCHAR", "p_att": "DOUBLE", "fold": "INTEGER"}


def test_no_series_in_multiple_folds(trained):
    con, _, _ = trained
    leaks = con.execute("""
        SELECT s.series_id FROM fct_winprob w JOIN fct_round_state s USING (event_id)
        GROUP BY s.series_id HAVING count(DISTINCT w.fold) > 1""").fetchall()
    assert leaks == []


def test_main_model_monotonic_in_att_alive(rows):
    X, names = feature_matrix(rows, MAPS)
    y = np.array(rows.column("att_won").to_pylist(), dtype=int)
    model = fit_main(X, y, names)
    grid = np.tile(X.mean(axis=0), (5, 1))
    grid[:, names.index("att_alive")] = np.arange(1, 6)
    p = model.predict_proba(grid)[:, 1]
    assert (np.diff(p) >= -1e-12).all()


def test_metrics_json_aggregates_only(trained):
    _, m, path = trained
    text = path.read_text()
    assert "event_id" not in text
    assert "e-0-1-0" not in text
    assert json.loads(text)["holdout"] == m["holdout"]


def test_sample_rounds(rows, tmp_path):
    con = duckdb.connect()
    con.register("_src", rows)
    con.execute("CREATE TABLE fct_round_state AS SELECT * FROM _src")
    m = train(con, MAPS, tmp_path / "m.json", sample=100)
    assert m["n_rounds"] == 100
    assert m["n_rows"] == 100 * EVENTS_PER_ROUND
    assert con.execute("SELECT count(*) FROM fct_winprob").fetchone()[0] == m["n_rows"]
    con.close()
