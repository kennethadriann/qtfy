# AI Workflow Log

How Claude Code (orchestrator, architecture, review) and Junie CLI (scoped build tasks) built QTFY.
Each Junie run is appended by `scripts/junie.sh`; the outcome line is filled in after review of `git diff`.

## 2026-11-29 — Day 1 (Claude Code)
- Scaffolded repo layout, `.gitignore` enforcing the GRID data license (data/, build/, *.zst, *.jsonl, *.duckdb, *.parquet, *.csv; only `app/data/` aggregates allowed).
- Checked installed Junie (26.10.12): `--trust-project` / `--log-prompt-usage` from the original plan do not exist; wrapper uses `--task`, `--output-format=json`, `--json-output-file`, `--skip-update-check`.
- Sparse-checked out the starter data, then moved it to `../stl-hackathon-2026-grid-starter` (outside the repo, `STL_DATA_DIR`) after reading the starter's `AGENTS.md`.
- Profiled one series' schema and found the handoff's "nearly every event has full state" was wrong (~6% full). Partial states still carry all 10 positions, so the design holds; alive comes from kill deltas, round time from timestamps.
- Wrote `pipeline/parse_feed.py` (single streaming pass), `pipeline/load.py` (parallel per-series parquet staging → DuckDB) and `models/10_dim.sql`, `20_fct.sql`, `90_checks.sql`. On 12 series, parsed round winners match the final box score for every team-game.

## Junie run 20261129-144041
**Task:** Write pytest unit tests in tests/test_parse_feed.py for pipeline/parse_feed.py (read that file first; also read pipeline/load.py SCHEMAS for the row fields).

HARD RULE: build every fixture synthetically inside the test (a helper that writes a list of envelope dicts to a .jsonl.zst file in pytest's tmp_path using 'from compression import zstd' with zstd.open(path, 'wt')). Do NOT read, list or open anything in ../stl-hackathon-2026-grid-starter, build/, or any *.zst/*.parquet/*.duckdb outside tmp_path. That data is licensed.

Envelope shape: {id, occurredAt (ISO 'Z'), seriesId, sequenceNumber, events:[{id, type, actor:{type,id,state,stateDelta}, action, target:{...}, seriesState, includesFullState}]}. Players in seriesState live at seriesState.games[].teams[].players[] with id, name, position {x,y}, money, loadoutValue, character {id}.

Cover, one test each:
1. session increments on each grid-started-feed (two sessions in one file).
2. game-started-round sets round_num from target.state.sequenceNumber; phase goes buy -> live (round-ended-freezetime) -> post (team-won-round) on events rows.
3. team-won-round sets winner_team_id (actor.id) and win_type (actor.stateDelta.round.winType) in rounds rows; plant_at set by first player-completed-plantBomb.
4. alive tracking: player-killed-player with target.stateDelta.round.alive=false makes that player's later positions rows alive=False within the round, and alive resets to True after the next game-started-round.
5. games rows come from the last full state that has games; the empty full state on grid-ended-feed must not wipe them.
6. series-!started-game target id appears in rollbacks rows.
7. player-damaged-player: damage_source from actor.stateDelta.round.damageDealtSources[0].source.name and damage_amount from actor.stateDelta.round.damageDealt.
8. parse_supplement flattens interpolated position/view/velocity into x,y,z,view_*,vel_* and keeps in_grid/quality.

Do not modify anything under pipeline/ or models/. If a test reveals a real bug, keep the test, mark it @pytest.mark.xfail(reason='...') and explain the bug in the reason. Do not git commit.
Acceptance: '.venv/bin/python -m pytest -q tests/test_parse_feed.py' exits 0.
**Log:** `docs/junie-runs/20261129-144041.log`
**Session:** `session-261129-144044-1nzs` · **Cost:** $0.37
**Outcome:** ✅ accepted. Reviewed diff: only `tests/test_parse_feed.py` added (266 lines), fixtures are synthetic in `tmp_path`, no licensed data paths, `pipeline/` untouched. 8/8 pass; no parser bugs surfaced. Claude Code kept the parser design; Junie wrote the test harness (`Feed` builder) and cases.

## Junie run 20261129-150116
**Task:** Smoke test of headless mode. Read-only: do not create, modify or delete any file. Run 'source .venv/bin/activate && python --version && python -m pytest -q tests' and report (1) the Python version and the path of the python executable used, (2) the pytest summary line. Do not open anything outside this repository.
**Log:** `docs/junie-runs/20261129-150116.log`
**Session:** `session-261129-150117-fhn7` · **Cost:** $0.12
**Outcome:** ✅ accepted. Headless smoke test passed: 18 s, Junie ran pytest inside `.venv` (Python 3.15.0), changed no files. Confirmed JSON output carries `sessionId`, `changes` and `llmUsage` (per-model cost), so `scripts/junie.sh` now appends session + cost to this log automatically.
