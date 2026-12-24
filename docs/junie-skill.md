<!-- A copy of the Claude Code command used in this project (.claude/skills/junie/SKILL.md). -->

---
name: junie
description: Delegate a bounded build task or an independent code review to JetBrains Junie CLI in the QTFY repo, then review and log the result. Use when the user types /junie or mentions Junie, and proactively whenever QTFY work splits off a self-contained module, unit tests, a UI component, a refactor, or when a milestone needs a second review.
argument-hint: "[review] <what to do>"
---

# Delegate to Junie

Request: $ARGUMENTS

Junie use is required and judged in this hackathon, so runs must do real work and be logged honestly. If the request is empty, propose the best Junie task from the current work and run it.

## 1. Decide who does it

| Give to Junie | Keep in Claude Code |
|---|---|
| Unit tests and synthetic fixtures (its best record here: finds edge cases, adds guards unasked) | Architecture, data model, `models/*.sql` metric definitions, thresholds |
| A new module or component against a written interface | Anything that needs the real GRID data or `build/qtfy.duckdb` |
| Mechanical refactors with tests in place | Statistical conclusions, methodology, insight wording |
| Read-only review of a diff before a commit or milestone | Integration, final review, commits |

Junie runs mostly on a Claude model here (see "Models" in the workflow log). Its review is a fresh context, not an independent kind of judgment: check its findings, and do not treat its agreement as proof.

A one-line edit is not worth a run. Past runs cost $0.12 to $2.46.

## 2. Write the task

One task per run. Include: the goal in one sentence; exact files to read; exact files it may touch; the interface or spec with concrete values; numbered acceptance criteria, ending with the test command. Do not repeat `AGENTS.md` (license, venv, scope); Junie loads it.

Specify behaviour, not intentions: Junie follows a spec literally. The 78 MB export happened because no size limit was given, so state limits such as size, speed and rows.

## 3. Run it

```bash
scripts/junie.sh "<task>"                        # build
scripts/junie.sh review "<scope and focus>"      # read-only; say the scope in words, e.g. "uncommitted changes in export/"
scripts/junie.sh continue <session-id> "<fix>"   # follow up, keeps Junie's context
```

- Run with `run_in_background: true`: runs take minutes. Do not poll; work on files Junie is not touching.
- One run at a time: runs share the working tree and the log.
- Never call `junie` directly, and never edit `scripts/junie.sh` in place during a run.
- Note `git status -s` before starting, so Junie's changes can be told apart from existing ones.

## 4. Review and log (always)

1. Read the whole diff, including new files. Confirm it stayed within the named files.
2. Run `make test` yourself. For a new test, check that it would fail if the code were wrong.
3. Verify each review finding against the code before acting on it.
4. Small problem: fix it. Misread spec: use `continue`. Wrong approach: revert only Junie's changes.
5. Replace `_pending review_` for that run in `docs/AI_WORKFLOW_LOG.md` with accepted, fixed or reverted, and why. Add the run to the table in `docs/JETBRAINS_TOOLING.md`.
6. Tell the user what Junie did, what you changed afterwards, and the cost.
