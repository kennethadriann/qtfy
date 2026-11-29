"""Load all VALORANT feeds -> build/stage/*.parquet -> build/qtfy.duckdb.

usage: python -m pipeline.load [--limit N] [--series ID ...] [--force] [--workers N]

Staging is per series and incremental: a series is re-parsed only if its parquet is
missing (or --force). Everything written here is under build/ (gitignored).
"""
from __future__ import annotations

import argparse
import csv
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

from pipeline.config import DATA_DIR, DB_PATH, MODELS_DIR, ROOT, STAGE_DIR

# Models 10-39 + 90 build facts/features; 40-89 are marts that need fct_winprob (pipeline.winprob).
CORE = lambda name: name[:1] in "123" or name.startswith("9")
from pipeline.parse_feed import parse_series, parse_supplement

S, I, F, B, T = pa.string(), pa.int64(), pa.float64(), pa.bool_(), pa.timestamp("ms", tz="UTC")

SCHEMAS = {
    "events": [("series_id", S), ("session", I), ("env_seq", I), ("ev_idx", I), ("event_id", S),
               ("occurred_at", T), ("type", S), ("game_id", S), ("round_num", I), ("phase", S),
               ("full_state", B), ("actor_type", S), ("actor_id", S), ("actor_team_id", S),
               ("actor_side", S), ("target_type", S), ("target_id", S), ("target_team_id", S),
               ("target_side", S), ("ability", S), ("damage_source", S), ("damage_amount", I),
               ("kill_weapon", S), ("actor_x", F), ("actor_y", F), ("target_x", F), ("target_y", F),
               ("clock_seconds", I), ("clock_backwards", B)],
    "positions": [("series_id", S), ("event_id", S), ("game_id", S), ("round_num", I),
                  ("occurred_at", T), ("player_id", S), ("team_id", S), ("x", F), ("y", F),
                  ("alive", B), ("money", I), ("loadout_value", I)],
    "rounds": [("series_id", S), ("session", I), ("game_id", S), ("round_num", I),
               ("started_at", T), ("live_at", T), ("won_at", T), ("ended_at", T),
               ("winner_team_id", S), ("win_type", S), ("plant_at", T)],
    "round_players": [("series_id", S), ("session", I), ("game_id", S), ("round_num", I),
                      ("snapshot", S), ("at", T), ("team_id", S), ("team_side", S),
                      ("player_id", S), ("player_name", S), ("agent", S), ("money", I),
                      ("loadout_value", I), ("armor", I), ("alive", B)],
    "games": [("series_id", S), ("session", I), ("game_id", S), ("game_number", I), ("map", S),
              ("patch", S), ("started_at", T), ("finished", B), ("series_valid", B),
              ("team_id", S), ("team_name", S), ("final_side", S), ("score", I), ("won", B)],
    "rollbacks": [("series_id", S), ("session", I), ("game_id", S)],
    "supplement": [("series_id", S), ("game_id", S), ("grid_event_id", S), ("in_grid", B),
                   ("occurred_at", T), ("player_id", S), ("ability", S), ("slot", S),
                   ("charges_consumed", I), ("quality", S), ("x", F), ("y", F), ("z", F),
                   ("view_x", F), ("view_y", F), ("view_z", F),
                   ("vel_x", F), ("vel_y", F), ("vel_z", F)],
}
SCHEMAS = {k: pa.schema(v) for k, v in SCHEMAS.items()}


def _write(table: str, sid: str, rows: list[dict]):
    d = STAGE_DIR / table
    d.mkdir(parents=True, exist_ok=True)
    pq.write_table(pa.Table.from_pylist(rows, schema=SCHEMAS[table]), d / f"{sid}.parquet",
                   compression="zstd")


def stage_one(sid: str, feed: str, supp: str | None) -> tuple[str, int]:
    rows = parse_series(sid, DATA_DIR / feed)
    if supp and (DATA_DIR / supp).exists():
        rows["supplement"] = parse_supplement(DATA_DIR / supp)
    else:
        rows["supplement"] = []
    for table, r in rows.items():
        _write(table, sid, r)
    return sid, len(rows["events"])


def series_index() -> list[dict]:
    with open(DATA_DIR / "val" / "series.csv", newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def stage(series: list[dict], force: bool, workers: int):
    todo = [s for s in series
            if force or not (STAGE_DIR / "supplement" / f"{s['series_id']}.parquet").exists()]
    print(f"staging {len(todo)}/{len(series)} series with {workers} workers", flush=True)
    t0, done, failed = time.time(), 0, []
    with ProcessPoolExecutor(max_workers=workers) as ex:
        futs = {ex.submit(stage_one, s["series_id"], s["file"], s.get("ability_supplement") or None): s
                for s in todo}
        for fut in as_completed(futs):
            sid = futs[fut]["series_id"]
            try:
                fut.result()
            except Exception as exc:  # keep going; report at the end
                failed.append((sid, repr(exc)))
            done += 1
            if done % 50 == 0 or done == len(todo):
                print(f"  {done}/{len(todo)}  {time.time() - t0:.0f}s", flush=True)
    for sid, err in failed:
        print(f"FAILED {sid}: {err}", file=sys.stderr)
    return failed


def run_models(con, select):
    for sql in sorted(MODELS_DIR.glob("*.sql")):
        if select(sql.name):
            print(f"  model {sql.name}", flush=True)
            con.execute(sql.read_text().replace("{{ASSETS}}", (ROOT / "assets").as_posix()))


def build_db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(DB_PATH))
    for table in SCHEMAS:
        glob = (STAGE_DIR / table / "*.parquet").as_posix()
        con.execute(f"CREATE OR REPLACE TABLE raw_{table} AS SELECT * FROM read_parquet('{glob}')")
    for name in ("games", "rosters", "teams", "players", "tournaments", "characters"):
        path = (DATA_DIR / "meta" / f"{name}.csv").as_posix()
        con.execute(f"CREATE OR REPLACE TABLE meta_{name} AS "
                    f"SELECT * FROM read_csv('{path}', all_varchar=true) WHERE title = 'val'")
    con.execute(f"CREATE OR REPLACE TABLE meta_series AS SELECT * FROM "
                f"read_csv('{(DATA_DIR / 'val' / 'series.csv').as_posix()}', all_varchar=true)")
    run_models(con, CORE)
    con.close()


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int)
    ap.add_argument("--series", nargs="*")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--skip-stage", action="store_true")
    a = ap.parse_args(argv)

    if not (DATA_DIR / "val" / "series.csv").exists():
        sys.exit(f"GRID data not found at {DATA_DIR}. Run `make data` or set STL_DATA_DIR.")
    series = series_index()
    if a.series:
        series = [s for s in series if s["series_id"] in set(a.series)]
    if a.limit:
        series = series[: a.limit]
    failed = [] if a.skip_stage else stage(series, a.force, a.workers)
    print("building duckdb", flush=True)
    build_db()
    print(f"done -> {DB_PATH}" + (f" ({len(failed)} series failed)" if failed else ""))


if __name__ == "__main__":
    main()
