# JetBrains Tooling

## Junie CLI: the builder and the critic
I used one JetBrains tool on this project, and I used it a lot: **Junie CLI**.

The twist is who was calling it. Claude Code started every logged run, through a script called [`scripts/junie.sh`](../scripts/junie.sh) and a [`/junie` command](junie-skill.md) written for this project. I talk to Claude Code. Claude Code talks to Junie. The story behind that is in [AI_SHOWCASE.md](AI_SHOWCASE.md).

The script has three modes:
- **Build:** one task, one spec.
- **`review`:** Junie reads the code and reports problems, but changes nothing.
- **`continue <session-id>`:** a follow-up, with the earlier context kept.

Every run saves its task, session, cost and changed files to the [workflow log](AI_WORKFLOW_LOG.md), with the full transcript in [junie-runs](junie-runs). Standing rules live in [`AGENTS.md`](../AGENTS.md), which Junie loads by itself. We started on version 26.10 and finished on 26.11.

## Who did what
- **Claude Code** owned the architecture, the data model (`models/*.sql`), metric definitions, statistics, UI design, and the review of every Junie change.
- **Junie** got one task at a time, with file paths, a written spec, and a clear definition of done. It built the test harnesses, the win-probability training module, the export and insight templates, the scout board and its tiles, the sealed brief, and the front-end tests. It also reviewed Claude Code's work.
- **The data license rule never moved:** Junie never reads the GRID data or the local database. It tests on made-up data, and Claude Code runs the real thing.

## Every run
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

## What Junie added without being asked
A forbidden-key license guard on every export write, stale-file cleanup, an extra `--sample` test, and an adaptation to the DuckDB 2.0 API change (`to_arrow_table`).
