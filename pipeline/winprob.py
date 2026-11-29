"""Round win-probability model (attacker perspective) on fct_round_state.

usage: python -m pipeline.winprob [--db build/qtfy.duckdb] [--sample N] [--out app/public/data/winprob_metrics.json]

Trains a logistic baseline and a monotonic gradient-boosted main model, validates on held-out
series, writes out-of-fold predictions to fct_winprob and aggregate metrics to JSON.
"""
from __future__ import annotations

import argparse
import json
import pathlib

import duckdb
import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score
from sklearn.model_selection import GroupKFold, GroupShuffleSplit

from pipeline.config import DB_PATH, ROOT

DEFAULT_METRICS_PATH = ROOT / "app" / "public" / "data" / "winprob_metrics.json"

BASE_FEATURES = ["att_alive", "def_alive", "alive_diff", "att_alive_loadout_k",
                 "def_alive_loadout_k", "round_time_s", "post_plant", "since_plant_s"]
BASELINE_FEATURES = ["att_alive", "def_alive", "post_plant"]
MONOTONIC = {"att_alive": 1, "def_alive": -1, "alive_diff": 1,
             "att_alive_loadout_k": 1, "def_alive_loadout_k": -1}
N_BINS = 10
N_FOLDS = 5
EPS = 1e-6

INPUT_COLUMNS = ["series_id", "game_id", "round_num", "event_id", "map", "att_alive",
                 "def_alive", "alive_diff", "att_alive_loadout", "def_alive_loadout",
                 "round_time_s", "post_plant", "since_plant_s", "att_won"]


def _col(data, name: str) -> np.ndarray:
    """Column as float64 numpy array, nulls -> 0."""
    if isinstance(data, pa.Table):
        c = data.column(name)
        if pa.types.is_boolean(c.type):
            c = pc.cast(c, pa.int8())
        c = pc.fill_null(pc.cast(c, pa.float64()), 0.0)
        return c.to_numpy()
    arr = np.asarray(data[name], dtype=object)
    return np.array([0.0 if v is None or v != v else float(v) for v in arr], dtype=np.float64)


def _str_col(data, name: str) -> np.ndarray:
    if isinstance(data, pa.Table):
        return np.asarray(data.column(name).to_pylist(), dtype=object)
    return np.asarray(data[name], dtype=object)


def feature_names(maps: list[str]) -> list[str]:
    """Stable feature names for a given MAPS list."""
    return BASE_FEATURES + [f"map_{m}" for m in maps]


def feature_matrix(data, maps: list[str]) -> tuple[np.ndarray, list[str]]:
    """Build (X, names) from a pyarrow Table or DataFrame-like; unknown map -> zero one-hot."""
    cols = {
        "att_alive": _col(data, "att_alive"),
        "def_alive": _col(data, "def_alive"),
        "alive_diff": _col(data, "alive_diff"),
        "att_alive_loadout_k": _col(data, "att_alive_loadout") / 1000.0,
        "def_alive_loadout_k": _col(data, "def_alive_loadout") / 1000.0,
        "round_time_s": _col(data, "round_time_s"),
        "post_plant": _col(data, "post_plant"),
        "since_plant_s": _col(data, "since_plant_s"),
    }
    map_col = _str_col(data, "map")
    for m in maps:
        cols[f"map_{m}"] = (map_col == m).astype(np.float64)
    names = feature_names(maps)
    X = np.column_stack([cols[n] for n in names]).astype(np.float64)
    return X, names


def make_baseline() -> LogisticRegression:
    return LogisticRegression(max_iter=1000)


def make_main(names: list[str]) -> HistGradientBoostingClassifier:
    return HistGradientBoostingClassifier(
        learning_rate=0.1, max_iter=300, max_leaf_nodes=31, l2_regularization=1.0,
        early_stopping=True, random_state=42,
        monotonic_cst=[MONOTONIC.get(n, 0) for n in names])


def baseline_idx(names: list[str]) -> list[int]:
    return [names.index(n) for n in BASELINE_FEATURES]


def fit_baseline(X: np.ndarray, y: np.ndarray, names: list[str]) -> LogisticRegression:
    """Fit the logistic baseline on [att_alive, def_alive, post_plant]."""
    return make_baseline().fit(X[:, baseline_idx(names)], y)


def fit_main(X: np.ndarray, y: np.ndarray, names: list[str]) -> HistGradientBoostingClassifier:
    """Fit the monotonic gradient-boosted main model."""
    return make_main(names).fit(X, y)


def _clip(p: np.ndarray) -> np.ndarray:
    return np.clip(p, EPS, 1.0 - EPS)


def _bins(p: np.ndarray) -> np.ndarray:
    return np.minimum((p * N_BINS).astype(int), N_BINS - 1)


def calibration_table(y: np.ndarray, p: np.ndarray) -> list[dict]:
    """10 equal-width bins: bin, mean_pred, mean_obs, n (means null for empty bins)."""
    b = _bins(p)
    out = []
    for i in range(N_BINS):
        m = b == i
        n = int(m.sum())
        out.append({"bin": i, "lo": i / N_BINS, "hi": (i + 1) / N_BINS,
                    "mean_pred": float(p[m].mean()) if n else None,
                    "mean_obs": float(y[m].mean()) if n else None, "n": n})
    return out


def ece(y: np.ndarray, p: np.ndarray) -> float:
    """Expected calibration error over 10 equal-width bins."""
    b = _bins(p)
    total = 0.0
    for i in range(N_BINS):
        m = b == i
        if m.any():
            total += m.sum() * abs(p[m].mean() - y[m].mean())
    return float(total / len(p))


def metrics(y: np.ndarray, p: np.ndarray, groups: np.ndarray) -> dict:
    """log_loss, brier, roc_auc (null if one class), ECE, n_rows, n_series."""
    auc = float(roc_auc_score(y, p)) if len(np.unique(y)) == 2 else None
    return {"log_loss": float(log_loss(y, p, labels=[0, 1])),
            "brier": float(brier_score_loss(y, p)),
            "roc_auc": auc, "ece": ece(y, p),
            "n_rows": int(len(y)), "n_series": int(len(np.unique(groups)))}


def _arrow(con: duckdb.DuckDBPyConnection, sql: str) -> pa.Table:
    rel = con.sql(sql)
    fetch = getattr(rel, "to_arrow_table", None) or rel.arrow
    return fetch()


def load_rows(con: duckdb.DuckDBPyConnection, sample: int | None = None,
              seed: int = 42) -> pa.Table:
    """Read fct_round_state; if sample, keep that many random rounds (game_id, round_num)."""
    cols = ", ".join(f"s.{c}" for c in INPUT_COLUMNS)
    if sample is None:
        return _arrow(con, f"SELECT {cols} FROM fct_round_state s ORDER BY s.event_id")
    sql = f"""
        WITH rounds AS (
            SELECT game_id, round_num FROM (
                SELECT DISTINCT game_id, round_num FROM fct_round_state
                ORDER BY game_id, round_num
            ) USING SAMPLE reservoir({int(sample)} ROWS) REPEATABLE ({int(seed)})
        )
        SELECT {cols} FROM fct_round_state s
        JOIN rounds r ON r.game_id = s.game_id AND r.round_num = s.round_num
        ORDER BY s.event_id
    """
    return _arrow(con, sql)


def oof_predictions(X: np.ndarray, y: np.ndarray, groups: np.ndarray,
                    names: list[str]) -> tuple[np.ndarray, np.ndarray]:
    """GroupKFold(5) by series: each row's p_att comes from a model that never saw its series."""
    p = np.full(len(y), np.nan)
    fold = np.full(len(y), -1, dtype=np.int32)
    for k, (tr, te) in enumerate(GroupKFold(n_splits=N_FOLDS).split(X, y, groups)):
        p[te] = fit_main(X[tr], y[tr], names).predict_proba(X[te])[:, 1]
        fold[te] = k
    return _clip(p), fold


def write_winprob(con: duckdb.DuckDBPyConnection, event_ids, p: np.ndarray,
                  fold: np.ndarray) -> None:
    """CREATE OR REPLACE fct_winprob(event_id, p_att, fold) from a pyarrow table."""
    tbl = pa.table({"event_id": pa.array(list(event_ids), pa.string()),
                    "p_att": pa.array(p, pa.float64()),
                    "fold": pa.array(fold, pa.int32())})
    con.register("_winprob_tmp", tbl)
    try:
        con.execute("""CREATE OR REPLACE TABLE fct_winprob AS
                       SELECT event_id::VARCHAR AS event_id, p_att::DOUBLE AS p_att,
                              fold::INTEGER AS fold FROM _winprob_tmp""")
    finally:
        con.unregister("_winprob_tmp")


def train(con: duckdb.DuckDBPyConnection, maps: list[str],
          metrics_path=DEFAULT_METRICS_PATH, sample: int | None = None, seed: int = 42) -> dict:
    """Validate both models on held-out series, write fct_winprob OOF + metrics JSON."""
    rows = load_rows(con, sample, seed)
    X, names = feature_matrix(rows, maps)
    y = _col(rows, "att_won").astype(int)
    groups = _str_col(rows, "series_id")
    rounds = {(g, r) for g, r in zip(_str_col(rows, "game_id"), _str_col(rows, "round_num"))}

    tr, te = next(GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
                  .split(X, y, groups))
    base = fit_baseline(X[tr], y[tr], names)
    p_base = _clip(base.predict_proba(X[te][:, baseline_idx(names)])[:, 1])
    main = fit_main(X[tr], y[tr], names)
    p_main = _clip(main.predict_proba(X[te])[:, 1])

    p_oof, fold = oof_predictions(X, y, groups, names)
    write_winprob(con, _str_col(rows, "event_id"), p_oof, fold)

    out = {
        "n_rows": int(len(y)), "n_series": int(len(np.unique(groups))),
        "n_rounds": len(rounds), "sample_rounds": sample, "seed": seed,
        "maps": list(maps), "features": names, "base_rate": float(y.mean()),
        "holdout": {"baseline": metrics(y[te], p_base, groups[te]),
                    "main": metrics(y[te], p_main, groups[te])},
        "calibration_main": calibration_table(y[te], p_main),
        "main_n_iter": int(main.n_iter_),
        "oof_main": {**metrics(y, p_oof, groups), "n_folds": N_FOLDS},
    }
    path = pathlib.Path(metrics_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, indent=2))
    return out


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--db", default=str(DB_PATH))
    ap.add_argument("--sample", type=int, default=None, help="number of rounds to sample")
    ap.add_argument("--out", default=str(DEFAULT_METRICS_PATH))
    args = ap.parse_args(argv)
    con = duckdb.connect(args.db)
    try:
        maps = [r[0] for r in con.execute(
            "SELECT DISTINCT map FROM fct_round_state WHERE map IS NOT NULL ORDER BY map").fetchall()]
        m = train(con, maps, args.out, sample=args.sample)
    finally:
        con.close()
    h = m["holdout"]
    print(f"rows={m['n_rows']} series={m['n_series']} rounds={m['n_rounds']} maps={len(maps)}")
    for k in ("baseline", "main"):
        r = h[k]
        auc = "n/a" if r["roc_auc"] is None else f"{r['roc_auc']:.4f}"
        print(f"{k:8s} log_loss={r['log_loss']:.4f} brier={r['brier']:.4f} "
              f"auc={auc} ece={r['ece']:.4f} (n={r['n_rows']}, series={r['n_series']})")
    print(f"oof main log_loss={m['oof_main']['log_loss']:.4f} -> fct_winprob, metrics -> {args.out}")


if __name__ == "__main__":
    main()
