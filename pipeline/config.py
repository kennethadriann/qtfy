"""Paths. The GRID data repo lives OUTSIDE this project (license: never commit it)."""
import os
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = pathlib.Path(
    os.environ.get("STL_DATA_DIR", ROOT.parent / "stl-hackathon-2026-grid-starter")
).resolve()
BUILD_DIR = ROOT / "build"            # gitignored
STAGE_DIR = BUILD_DIR / "stage"       # per-series parquet, gitignored
DB_PATH = BUILD_DIR / "qtfy.duckdb"   # gitignored
MODELS_DIR = ROOT / "models"
