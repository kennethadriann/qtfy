# QTFY: standing rules for Junie

QTFY measures whether a VALORANT team's utility wins rounds. Python + DuckDB pipeline (`pipeline/`, `models/*.sql`, `export/`), React + Vite app (`app/`).

## Data license (a breach disqualifies the project)
- Never read, copy or query `../stl-hackathon-2026-grid-starter`, `build/`, any `*.duckdb`, `*.parquet`, `*.jsonl`, `*.zst`, or `~/proj/vlml/data/`.
- Never run `make build`, `winprob`, `marts`, `export` or `all`, or any script's `main()` against the real database.
- Test on synthetic data only: in-memory DuckDB or `tmp_path`.

## Working rules
- Touch only the files the task names. If another file must change, say so in the final answer instead of changing it.
- Do not change metric definitions, thresholds or SQL logic in `models/` unless the task says so. Report problems you find.
- Python: always `.venv/bin/python`. Never install into system Python. No new dependencies unless asked.
- Do not commit, push, or edit `docs/AI_WORKFLOW_LOG.md` or `docs/junie-runs/`.
- Tests: `.venv/bin/python -m pytest -q` and `cd app && npm test`. App changes must also pass `cd app && npx tsc -b --noEmit`.

## Final answer
List files changed, the test command and its result, anything you could not verify, and bugs you noticed but did not fix (`file:line`).
