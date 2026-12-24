# QTFY: every team has a tell

VALORANT scouting that grades its own homework. QTFY finds what an opponent does more than other teams, says it in plain language with the sample size attached, and shows how often its past calls came true.

Built for the Cloud9 x JetBrains "Sky's The Limit" Hackathon 2026, Category 1.

## What a coach gets
- **Scout:** a team's strongest habits on a map, traps included, each with a confidence label and the number of rounds behind it.
- **Sealed brief** (real matches need the source data): pick a past Cloud9 match and read the brief QTFY would have written from earlier games only. Press Reveal and each call turns right or wrong.
- **Match plan:** where their traps go against where we like to plant, who they play now, and which agents to stop preparing for.
- **Usual scans:** where Sova and Fade stand and which way they usually aim.
- **Stacks:** how they stack each site, and which early skill gives it away.
- **Rounds and combos:** every round behind a habit and what happened next, and skills they use together. Real matches need the source data (see below).
- **Self-scout:** the same board pointed at Cloud9, so you see what opponents can read.

## Does it work?
Tested on 1,993 past team-games, using only games played before each one:

| Label | Calls tested | Beat a generic scouting report |
|---|---|---|
| Sure | 1,125 | 74% |
| Fairly sure | 6,041 | 59% |

When QTFY said 64%, it happened 65% of the time. The rules, limits and the things that did **not** work are in [docs/METHODOLOGY.md](docs/METHODOLOGY.md).

## Run it
```bash
(cd app && npm install) # app packages, needs Node 20 or newer
make app                # http://localhost:5173, using the aggregates in this repo
```
That is all you need to try it. Match-level data is not in this repo, so round lists, combos, rounds to watch and the sealed brief show made-up matches marked "Example" (`app/src/example/`).

### Rebuild from the source data
This also replaces the examples with real matches on your own machine.
```bash
make setup            # Python environment
make data             # GRID starter data, cloned next to this repo (override with STL_DATA_DIR)
make all              # feeds -> DuckDB -> win probability -> marts -> aggregate JSON
make local            # per-match and per-round views for the local demo only (build/local, never committed)
make test
```

## How it is built
GRID feeds → DuckDB (`models/*.sql`, every metric defined once) → aggregate JSON (`export/`) → React app (`app/`).
Claude Code ran JetBrains Junie as a tool: it wrote the specs, called Junie CLI through [`scripts/junie.sh`](scripts/junie.sh), then reviewed and tested what came back. See [how they worked together](docs/AI_SHOWCASE.md), [docs/JETBRAINS_TOOLING.md](docs/JETBRAINS_TOOLING.md) and [docs/AI_WORKFLOW_LOG.md](docs/AI_WORKFLOW_LOG.md).

## Data license
The MIT license covers the QTFY source code only. It does not cover the GRID esports data, which its owners license separately under the terms in the starter repo.

GRID data is not in this repo and must be fetched from the starter repo. Only team-level aggregates are committed. Single-match results and round times are finer than that, so they are written to a git-ignored folder and served only by the local dev server. `make check-license` checks that no data files are tracked.

VALORANT is a trademark of Riot Games. This project is not endorsed by Riot Games.
