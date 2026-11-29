# AI Workflow Log

How Claude Code (orchestrator, architecture, review) and Junie CLI (scoped build tasks) built QTFY.
Each Junie run is appended by `scripts/junie.sh`; the outcome line is filled in after review of `git diff`.

## 2026-11-29 — Day 1 (Claude Code)
- Scaffolded repo layout, `.gitignore` enforcing the GRID data license (data/, build/, *.zst, *.jsonl, *.duckdb, *.parquet, *.csv; only `app/data/` aggregates allowed).
- Checked installed Junie (26.10.12): `--trust-project` / `--log-prompt-usage` from the original plan do not exist; wrapper uses `--task`, `--output-format=json`, `--json-output-file`, `--skip-update-check`.
- Sparse-checked out the starter data (`meta/`, `val/`, `val-ability-supplements/`) into gitignored `data/`.
