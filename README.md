# QTFY — every team has a tell

Opponent scouting for VALORANT that measures whether a team's utility actually wins rounds, and says so in plain language with the sample size attached.

Built for the Cloud9 x JetBrains "Sky's The Limit" Hackathon 2026 (Category 1).

## Setup
```bash
make setup   # venv + deps
make data    # sparse-checkout of the GRID starter data into ../stl-hackathon-2026-grid-starter (override with STL_DATA_DIR)
make build   # feeds -> build/stage/*.parquet -> build/qtfy.duckdb (all gitignored)
make export  # aggregate-only JSON -> app/data/
```

## Data license
The GRID data is **not** in this repo and must be fetched from the starter repo. Only aggregate results are committed or deployed. See `docs/HANDOFF.md` §4.
