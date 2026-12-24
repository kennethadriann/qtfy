# JetBrains Tooling

## Junie CLI: the build partner
Junie CLI (26.10, now 26.11) runs headlessly from Claude Code through `scripts/junie.sh`, which has three modes: a build task, `review` (Junie's read-only code reviewer) and `continue <session-id>` (follow up with context kept). Standing rules such as the data license live in `AGENTS.md`, which Junie loads itself. The wrapper logs each task, the session id, the cost and the files changed to `docs/AI_WORKFLOW_LOG.md`, and keeps the full transcript in `docs/junie-runs/`.

Every logged run was started by Claude Code, which calls Junie as a tool, using the [`/junie` command](junie-skill.md) written for this project.

**Division of labor**
- **Claude Code** owns architecture, the data model (`models/*.sql`), metric definitions, statistical method, UI design, and review of every Junie diff.
- **Junie** gets one bounded task per run, with file paths, a written spec and acceptance criteria. It has built test harnesses, the win-probability training module, the aggregate export and insight templates, the scout board and its tiles, the sealed brief, and front-end tests. It also reviews Claude Code's work.
- **License rule given to Junie on every task:** never read the GRID data or the local DuckDB; test on synthetic data only. Claude Code runs the real data.

| Run | Task | Cost | Outcome |
|---|---|---|---|
| `20261129-144041` | Add Synthetic Pytest Coverage for Feed Parsing | $0.37 | Accepted |
| `20261129-150116` | Run Read-Only Headless Python Smoke Test | $0.12 | Accepted |
| `20261129-150303` | Implement and Test the Round Win-Probability Pipeline | $0.65 | Accepted |
| `20261129-151507` | Build Aggregate Export Pipeline and Insight Tests | $0.78 | Accepted, then fixed by Claude Code (export size 78 MB → 18 MB) |
| `20261129-152508` | Add Vite App Data and Map Unit Tests | $0.38 | Accepted |
| `20261129-154822` | Map label collisions and table-map linking | $0.78 | Accepted |
| `20261130-142250` | Theme and calibration components | $0.40 | Accepted |
| `20261225-005748` | Backtest tests and independent review; found real bugs in Claude Code's backtests | $0.87 | Accepted |
| `20261225-010043` | Accidental launch by Claude Code, no changes | $0.18 | None |
| `20261225-010224` | Fix the backtest bugs it found | $1.52 | Accepted |
| `20261225-013103` | Port the approved scout board to React | $2.17 | Accepted |
| `20261225-015544` | Sealed Brief view | $1.42 | Accepted; layout redone by Claude Code after a browser check |
| `20261225-020425` | Trap map, line-up and rounds-to-watch tiles | $1.88 | Accepted with small fixes |
| `20261225-021648` | Independent review of the whole branch | $1.17 | 4 findings, all fixed |
| `20261225-042259` | Every round behind a habit | $1.00 | Accepted with small changes |
| `20261225-053355` | Combos and site-stack tiles | $1.03 | Accepted; layout and wording changed after a browser check |
| `20261225-060828` | Usual scans tile | $1.05 | Accepted with small changes |
| `20261225-070724` | Wording and spelling cleanup before submission | $0.69 | Accepted |
| `20261225-074359` | `--review` of everything added since the last review | $2.46 | 7 findings, 6 real and fixed |
| | **Total (19 runs)** | **$18.92** | |

**What Junie added beyond the spec:** a forbidden-key license guard on every export write, stale-file cleanup, an extra `--sample` test, and an adaptation to the DuckDB 2.0 API change (`to_arrow_table`).

## IDEs
| Tool | Used for |
|---|---|
| PyCharm / DataGrip | _To fill in: open `build/qtfy.duckdb` in DataGrip to browse marts; PyCharm for pipeline debugging._ |
