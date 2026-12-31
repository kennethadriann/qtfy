# I Put One AI Agent in Charge of Another

*My entry for the Best AI-Powered Workflow Story bonus prize.*

For my last hackathon project, [VLML](https://kennethadriann.github.io/vlml/), I wrote about Peter Brand, the analyst from Moneyball. My pitch was simple: build the data layer, then let the best AI available be Peter Brand.

This time I had a different problem. I had two AI agents and one of me.

**JetBrains Junie** and **Claude Code** can both write code. So who does what? And who checks the work?

My answer: give them different jobs. Then let one run the other.

## The Hack

I talk to Claude Code. Claude Code runs Junie.

That's it. That's the hack.

```
Me  ->  Claude Code  ->  scripts/junie.sh  ->  Junie CLI (no window, JSON output)
             ^                                        |
             +---- diff, test results, cost, log -----+
```

Junie has a command line version. Claude Code can use a command line. Once you notice that, one agent is just another tool the other one can call.

Two small files make it work:

- **[`scripts/junie.sh`](../scripts/junie.sh)** is about 45 lines. It has three modes: build something, review something without touching it, or continue an earlier session. Every run saves the task, the session, the cost and the changed files to a log.
- **[A `/junie` command](junie-skill.md)** tells Claude Code what to hand over, how to write the spec, and what to do when the work comes back. Read the diff. Run the tests. Never just accept it.

It started with me typing "remember to utilize junie". Then I asked for a command instead. Now it's one word.

## The Team

| Who | Job |
|---|---|
| **Me** | What to build, what a coach needs, what looks right, every yes and no |
| **Claude Code** | Data model, metric definitions, statistics, specs, checking every change |
| **Junie** | Building from specs, writing tests, reviewing code |

My job was mostly to have opinions. I sent the design back more than once. One version looked AI-generated. The next was clean but boring. No test catches that.

## How a Task Moves

1. Claude Code writes a spec: which files, which rules, and what "done" means.
2. The script sends it to Junie and logs the run.
3. Junie builds it, runs the tests, and says what it couldn't verify.
4. Claude Code reads the diff, runs it on the real data, and opens it in a browser.
5. The result goes in the log: accepted, fixed, or no change, and why.

One rule never moved: **Junie doesn't see the match data.** The data license is strict, so [`AGENTS.md`](../AGENTS.md) lists what's off limits and Junie tests on made-up data. That sounds like a limitation. It gave us better tests.

## The Moments That Mattered

**Junie caught bugs in Claude Code's statistics.** QTFY's whole pitch is that it tests its own advice. So if the tests are wrong, there is no pitch. I had Junie review them cold. It found real bugs, and a second run fixed them.

**Junie added a guard nobody asked for.** While building the export, it wrote a check that refuses to save any file with match-level fields in it. That guard still runs on every export.

**Junie did the final review.** It came back with seven findings. Claude Code checked each one against the real data. Six were real, and we fixed them. The seventh needed a case that shows up in none of 1,095,335 rows. And while checking, Claude Code found one of the six mistakes in a second place.

**Then both of them missed one.** Right before making this repo public, I asked Claude Code for one more check. It turned out 253 of our 1,028 map entries came from a single game, which is basically a match result. Two agents, three reviews and a full test suite had all walked past it. Now nothing is published with fewer than two games behind it, and there's a test for that.

That last one is my favorite. Not because it's flattering. Because it's the honest version of working with AI.

## What Didn't Work

- **Specs without a picture.** Junie's screens matched the spec and passed the tests. Some still looked wrong: odd gaps, the same advice under every row. Now every screen gets opened in a browser.
- **Specs without limits.** The first export was correct. It was also 78 MB. Nobody had said how big it could be.
- **One accidental run.** Claude Code launched Junie by mistake while testing the script. It cost $0.18, and it's in the log.

## What I Learned

- **Give agents roles, not just tasks.** Builder, checker, decision-maker. It's the same reason teams have code review.
- **A second agent is a fresh pair of eyes, not a second opinion.** Junie ran partly on Claude models here. It catches what the first agent stopped seeing, but the two agreeing isn't proof.
- **One task per run.** Name the files. Say what not to touch. Say how big is too big.
- **Write the words first, then ask for the screen.** The best Junie runs came after the logic and the sentences were already done.
- **Log everything, especially the bad runs.** It's the only reason I can write this page without guessing.
- **Someone still has to ask "are we sure?"** That's the human's job.

Peter Brand didn't replace the scouts. Two AI agents didn't replace me either. They just made it a lot more worthwhile to ask good questions.

## The Numbers

19 Junie runs. $18.92 in total. 18 useful, one accidental.

The three code reviews cost $4.50 together. Best money I spent on this project.

Every task and outcome is in the [workflow log](AI_WORKFLOW_LOG.md). The full transcripts are in [junie-runs](junie-runs). Tool details are in [JetBrains Tooling](JETBRAINS_TOOLING.md).
