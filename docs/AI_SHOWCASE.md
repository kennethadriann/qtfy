# I Put One AI Agent in Charge of Another

*My entry for the Best AI-Powered Workflow Story bonus prize.*

The best code review on this project was one AI telling another AI that its math was wrong.

It was right, too.

I didn't plan it that way. I had two agents, **JetBrains Junie** and **Claude Code**, and one of me. Both can write code. So who does what? And who checks the work?

Most people pick one. I made one the other's boss.

## The Hack

I talk to Claude Code. Claude Code runs Junie.

That's it. That's the hack.

```
Me  ->  Claude Code  ->  scripts/junie.sh  ->  Junie CLI
             ^                                    |
             +----- changes, tests, log ----------+
```

Junie has a command line version. Claude Code can use a command line. Once you notice that, you stop seeing two tools. You see a team, and one of them can delegate.

Two small files make it work:

- **[`scripts/junie.sh`](../scripts/junie.sh)**, a short script with three modes: build this, review this, or pick up where you left off. Every run gets logged.
- **[A `/junie` command](junie-skill.md)** that tells Claude Code what to hand over, how to write the spec, and the rule that matters most: never just accept what comes back.

It started with me typing "remember to utilize junie". Now it's one word.

## The Team

In my [last hackathon post](https://kennethadriann.github.io/vlml/), AI was Peter Brand, the analyst from Moneyball. This time Peter Brand got a colleague.

- **Claude Code is the analyst.** Data model, statistics, specs, and checking every change.
- **Junie is the builder and the auditor.** It built most of the screens and tests. Then it reviewed the analyst's work.
- **I'm the one who has to say yes.** What to build, what a coach needs, what looks right.

Don't underrate that last job. I sent the design back because it looked AI-generated. The next one was clean, and boring. One cut of the demo video was missing the actual demo. Every test was passing. No test catches that.

## The Day Junie Audited the Math

QTFY is a VALORANT scouting tool with one promise: it tests its own advice. So if the tests are wrong, there is no product.

Claude Code wrote those tests. I could have asked Claude Code if they were good. It's a bit like asking a student to grade their own exam.

So Junie got the job. It came back with real bugs:

- In one part of the tests, results from the "unseen" matches were leaking into the averages. **A few answers had slipped into the exam.**
- Missing results were being counted as zeros.
- The "other teams" number in the test didn't match the one in the app.

Then Claude Code checked the checker. Junie had said the tests gave the same result every time. They didn't: run them twice, and three numbers moved.

So it all went back to Junie to fix, and we ran everything again.

**QTFY still failed.** The habits it was so sure about showed up a lot less often in newer matches.

That was the best bad news of the project. Before the audit, a failure could have been a bug. After it, we knew the failure was real. So the confidence labels got thrown out and rebuilt, and that became the heart of QTFY.

No audit, no product.

## The Guard Nobody Asked For

The match data comes with a strict license. Publish match-level data and you're disqualified.

So Junie never sees it. [`AGENTS.md`](../AGENTS.md) lists what's off limits, and Junie tests on made-up data.

Then, while building the export, Junie added something that wasn't in the spec: a check that refuses to save any file with match-level fields in it. It wasn't allowed to see the data, and it still put a lock on the door.

That check still runs on every export.

## The One They Both Missed

At the end, Junie reviewed everything one more time. Most of its findings were real, and we fixed them. While checking one, Claude Code found the same mistake in a second place. The auditor and the analyst, catching each other again.

Everything passed. Everybody was happy. I was about to make the repo public.

So I asked one more time: are we good?

We weren't. **253 of our 1,028 map entries came from a single game.** That's not a habit. That's basically a match result, in a project that isn't allowed to publish match results.

Two agents, every review and the whole test suite had walked right past it. Now nothing ships with fewer than two games behind it, and there's a test to keep it that way.

That's my favorite moment, because it's the honest version of working with AI. The agents were great. Somebody still had to ask.

## What Went Wrong

- **We forgot to say how big.** Junie built the first export exactly to spec. It was 78 MB. Correct, and useless on the web.
- **We described a screen and never looked at it.** Junie couldn't open a browser, so screens passed every test with holes in the layout. Now Claude Code opens each one.
- **The boss pressed the wrong button.** Claude Code was testing the script and sent Junie a real task by accident: "continue abc". Junie changed nothing and asked what it meant. Honestly, the most professional moment in the whole log.

## What I Learned

- **Give agents roles, not just tasks.** Builder, checker, decision-maker. There's a reason teams don't let you approve your own pull request.
- **Never let an agent grade its own exam.** Get a fresh pair of eyes. But two agents agreeing isn't proof: Junie ran partly on Claude models here, so they can share blind spots.
- **The spec is the work.** One task. Name the files. Say what not to touch. Say how big is too big.
- **Rules make better work.** Hiding the real data from Junie sounded like a limitation. It gave us a test suite anyone can run.
- **Log the bad runs too.** They're the best part of this page.
- **Ask "are we sure?" one more time than feels necessary.** That one's still a human job.

Peter Brand didn't replace the scouts. Two agents didn't replace me either. They did the building, the checking, and the arguing.

**I just had to keep asking good questions.**

## See for Yourself

It's all there, bad runs included: the [workflow log](AI_WORKFLOW_LOG.md), the [full transcripts](junie-runs), and the [JetBrains tooling notes](JETBRAINS_TOOLING.md).
