# JetBrains Tooling

## Junie CLI: the build partner
Junie CLI 26.10 runs headlessly from Claude Code through `scripts/junie.sh`. The wrapper logs each task, the session id, the cost and the files changed to `docs/AI_WORKFLOW_LOG.md`, and keeps the full transcript in `docs/junie-runs/`.

**Division of labour**
- **Claude Code** owns architecture, the data model (`models/*.sql`), metric definitions, statistical method, UI design, and review of every Junie diff.
- **Junie** gets one bounded task per run, with file paths, a written spec and acceptance criteria. It has built test harnesses, the win-probability training module, the aggregate export + insight templates, and front-end tests.
- **License rule given to Junie on every task:** never read the GRID data or the local DuckDB; test on synthetic data only. Claude Code runs the real data.

| Run | Task | Cost | Outcome |
|---|---|---|---|
| `20261129-144041` | Add Synthetic Pytest Coverage for Feed Parsing | $0.37 | Accepted |
| `20261129-150116` | Run Read-Only Headless Python Smoke Test | $0.12 | Accepted |
| `20261129-150303` | Implement and Test the Round Win-Probability Pipeline | $0.65 | Accepted |
| `20261129-151507` | Build Aggregate Export Pipeline and Insight Tests | $0.78 | Accepted, then fixed by Claude Code (export size 78 MB → 18 MB) |
| `20261129-152508` | Add Vite App Data and Map Unit Tests | $0.38 | Accepted |
| | **Total** | **$2.30** | |

**What Junie added beyond the spec:** a forbidden-key license guard on every export write, stale-file cleanup, an extra `--sample` test, and an adaptation to the DuckDB 2.0 API change (`to_arrow_table`).

## IDEs
| Tool | Used for |
|---|---|
| PyCharm / DataGrip | _To fill in: open `build/qtfy.duckdb` in DataGrip to browse marts; PyCharm for pipeline debugging._ |
