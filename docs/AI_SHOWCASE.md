# We ran Junie from inside Claude Code

*Entry for the Best AI-Powered Workflow Story bonus prize.*

QTFY is a VALORANT scouting app that tests its own advice. One person directed two coding agents: JetBrains **Junie** and Claude Code. The useful part was not speed. It was that the agents had different jobs and checked each other.

## The hack: one agent calls the other
Every run in our log started the same way: Ken talked to Claude Code, and Claude Code ran Junie as a tool, from the command line:

```
Ken  ->  Claude Code  ->  scripts/junie.sh  ->  Junie CLI (no window, JSON output)
              ^                                        |
              +---- diff, test results, cost, log -----+
```

Two small files make it work:
- **[`scripts/junie.sh`](../scripts/junie.sh)**, about 45 lines. It runs Junie CLI in one of three modes: build a task, review code without changing it, or continue an earlier session. It then writes the task, the session, the cost and the changed files to a log.
- **[A `/junie` command for Claude Code](junie-skill.md)**. It tells Claude Code which work to hand over, how to write the spec, and to never accept a result without reading the diff and running the tests.

So "remember to use Junie" became one word. Claude Code kept working on something else while Junie built, then picked up the result, checked it and logged it.

## Who did what

| | Owned |
|---|---|
| **Ken** | What to build, what a coach needs, what looks right, every go or no |
| **Claude Code** | Data model, metric definitions, statistics, specs, final review of each change |
| **Junie** | Building from specs, tests, and independent code review |

## How a task moved
1. Claude Code wrote a spec: the files to touch, the exact rules, and what "done" means.
2. `scripts/junie.sh` sent it to Junie CLI and logged the task, session, cost and changed files.
3. Junie built it, ran the tests, and listed anything it could not verify.
4. Claude Code reviewed the diff, ran it on the real data, and checked it in a browser.
5. The outcome went in the log: accepted, fixed, or no change, and why.

Junie never saw the match data. `AGENTS.md` tells it which paths are off limits, and it tested everything on made-up data. That kept the data license safe and led to better tests.

## Four moments that mattered

**Junie caught mistakes in Claude Code's statistics.** Our main claim is that QTFY tests itself, so the tests had to be right. We asked Junie to review the backtests cold. It found real bugs, and we gave it a second run to fix them.

**Junie reviewed the whole branch before we called it finished.** It returned four findings with file, line and a failing case. One was that a published line-up could rest on a single game. All four were fixed.

**Junie did the last check before submission.** It read everything added since its previous review and returned seven findings. Claude Code tested each one on the real data, which Junie is not allowed to see. Six were real and were fixed. The seventh could not happen: it needed a case that appears in none of 1,095,335 rows. While checking, Claude Code found one of the six mistakes in a second place too.

**Junie added a guard nobody asked for.** While building the export, it added a check that refuses to write any file containing match-level fields. That guard still runs on every export.

## What did not work
- **Specs without a picture.** Junie's tiles matched the spec and passed the tests, but some looked wrong in a browser: gaps between tiles, and advice repeated under every row. Tests do not catch that, so we now look at every screen at desktop and phone width.
- **A wasted run.** Claude Code once started Junie by accident while testing the script. It cost $0.18 and it is in the log.
- **Scale.** The first export was correct and 78 MB. A spec should state size limits, not just behaviour.

## What we would tell another team
- **Put the logic and the wording in one file, then ask for the screen.** Our later tiles came back almost ready because Junie only had to display finished sentences.
- **Give one bounded task per run.** Name the files. Say what not to touch.
- **Use the second agent as a critic.** Two reviews cost $2.04 together and found bugs our own tests had missed.
- **Log everything, failures included.** It is how we can write this page without guessing.

## The numbers
19 Junie runs, $18.92 in total: 18 useful, one accidental. The cheapest useful run cost $0.12 and the most expensive, the final review, cost $2.46.

Every task and outcome: [AI_WORKFLOW_LOG.md](AI_WORKFLOW_LOG.md). Full transcripts: [junie-runs](junie-runs). Tool details: [JETBRAINS_TOOLING.md](JETBRAINS_TOOLING.md).
