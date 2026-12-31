# Submission pack

Deadline: Jan 12, 2027, 11:00am PT (Jan 13, 3:00am Manila). Requirements read from the [rules](https://cloud9.devpost.com/rules) and [submission specifics](https://cloud9.devpost.com/details/submission-specifics) on 2026-12-25.

## Checklist

| Needed | Status |
|---|---|
| Category 1 (VAL/GC) selected on the form | Choose on the form |
| Public GitHub repo, MIT license showing in the About section | https://github.com/kennethadriann/qtfy |
| Working demo link, free to use until Feb 3, 2027 | https://qtfy.kennn.cc |
| YouTube video, public, under 3 minutes | Film ready (2:01); not uploaded yet |
| Text description | Below |
| Methodology write-up | Below (short), [METHODOLOGY.md](METHODOLOGY.md) (full) |
| JetBrains tooling explanation | Below (short), [JETBRAINS_TOOLING.md](JETBRAINS_TOOLING.md) (full) |
| Bonus prize link: Best AI-Powered Workflow Story | [AI_SHOWCASE.md](AI_SHOWCASE.md) |

## Name and tagline
**QTFY** (say it like "sci-fi"): every team has a tell.

**Elevator pitch:** VALORANT scouting that grades its own homework. QTFY shows coaches what an opponent does more than other teams, in how many rounds, and how often calls like it came true.

# About the project
Paste everything from "Inspiration" down to "Built with" into the Devpost box.

## Inspiration
There's a scene in Moneyball that every data person remembers. The scouts argue about which players look like winners. Then Peter Brand walks in with the numbers.

I'm an analytics engineer, and I play VALORANT. For my last hackathon project, [VLML](https://kennethadriann.github.io/vlml/), I built a data layer and let AI be Peter Brand.

This time, one question kept bugging me: **how do you know Peter Brand is right?**

Every scouting tool can tell a coach what a team does. Few tell you how often that kind of advice turned out to be true. A coach has minutes before a match, not hours. A confident wrong note is worse than no note.

So I built a scout that grades its own homework.

The name comes from `QUALIFY`, the SQL keyword that filters results after the math is done. That's the whole idea. Every insight has to qualify before a coach sees it. Say it like "sci-fi".

## What it does
Pick an opponent, a map and a side. QTFY answers what a coach would ask:

- **What do they do more than other teams?** Their strongest utility habits, on the map, with the spot and the number of rounds.
- **Where do their traps go?** Right next to where we like to plant.
- **How do they stack sites?** And which early skill gives it away.
- **Which way do their scans go?** Where Sova and Fade stand, and where they usually aim.
- **Who do they play now?** So nobody prepares for an agent they dropped.
- **What can they read about us?** Same board, pointed at Cloud9.

Every habit shows its sample size, how other teams compare, and one plain label: Sure, Fairly sure, or Don't lean on it.

With the match data on the coach's own machine, it goes deeper:

- **Every round behind a habit.** Opponent, round, time on the clock, and what happened next.
- **Plays they run together.** Skills that two or three players use within five seconds of each other.
- **The sealed brief.** My favorite part. Pick a past Cloud9 match and read the brief QTFY would have written before it, using earlier games only. Then press Reveal and watch each call turn right or wrong.

In the public demo, these three run on made-up matches marked "Example", because the data license doesn't allow publishing match-level data. Everything else in the demo is real.

## How we built it
The data model is still the product. GRID's event feeds go into DuckDB, and every metric is defined once, in SQL. A win-probability model, tested on series it never saw (AUC 0.83), works out what each skill is worth. The app reads small summary files, so it's fast.

Then there's the fun part: **I ran one AI agent from inside another.** I talk to Claude Code. Claude Code writes a spec, calls JetBrains Junie from the command line, gets the work back, tests it, and logs the result. Claude Code owned the data model and the statistics. Junie built the pieces and reviewed the code.

## Challenges we ran into
**Our first "sure" label was wrong.** Habits we marked as sure showed up in 36% of rounds in older games, but only 23% in newer ones. So the labels got thrown out and rebuilt around forecasts tested on later matches.

**We were missing most of the traps.** We only counted utility used after barriers drop. Traps go down before that.

**The data has limits.** It shows where a player used a skill, not where it landed. QTFY says so instead of guessing.

## Accomplishments that we're proud of
**QTFY shows you when it was wrong.** In the sealed brief, the misses sit right next to the hits.

**And it checks out.** QTFY went back through 1,993 past team-games and made its calls using only the games played before each one.

- **"Sure" calls beat a generic scouting report 74% of the time.** "Fairly sure" calls did it 59% of the time. Beating it means our number landed closer to what happened than the average for other teams did.
- **When QTFY said 64%, it happened 65% of the time.**
- **Stack signals came true 59% of the time,** against a usual 40%. They fade by 30 seconds, and the app says so.

One honest note: the label cut-offs were chosen on the same history, so expect real results to be slightly lower.

## What we learned
- **A good story isn't a finding.** "They always leave this site open" sounds great in a scouting report. It turned out to be mostly the map, not the team. So we don't claim it.
- **Most teams' utility isn't special.** One team's version of a skill is almost never measurably better than another's. What differs is how often they use it, and where.
- **Plain words are harder than charts.** "10 of 24 rounds" beats a heatmap when you have two minutes.
- **The coach still decides.** QTFY's job is to say how much to trust each note.

## What's next for QTFY
Smoke landing spots, once the estimates are checked against video. Filters for players and patches. An Operator view.

Every team has a tell. QTFY tells you which ones to trust.

# Built with
Add each one as its own tag: junie, claude-code, python, duckdb, sql, scikit-learn, typescript, react, vite, vercel, grid

# Everything else

## Methodology (short)
The question: is this a real habit, or a lucky streak?

1. **Compare with everyone else.** A habit only counts when a team does it more than other teams on the same map and side, in rounds where they had that agent.
2. **Forecast, then test.** Each habit becomes a forecast built from earlier games. With only a few rounds, it's pulled toward what other teams do. Then it's scored on the next match, and that score sets the label.
3. **Say what it's worth.** We measure the change in win chance 10 seconds after a skill, against similar moments without it. If the effect isn't clear, the app says so.
4. **Say what we don't know.** Landing spots aren't in the data. And what happened after a skill isn't proof that the skill caused it.
5. **Never lean on one game.** Nothing is published with fewer than two games behind it.

The data in the app: 40,530 rounds from 817 pro series, 2025 to 2026. The full version, with the limits and the ideas that failed, is in [METHODOLOGY.md](METHODOLOGY.md).

## JetBrains tooling (short)
**Junie CLI was the builder and the critic, and Claude Code was the one calling it.** I never had to switch tools: a small script, `scripts/junie.sh`, lets Claude Code hand Junie a spec and get the work back.

Junie wrote the win-probability training module, the export with its data-license guard, most of the app's screens, and most of the tests.

It was just as useful as a reviewer. It found real bugs in our backtests, four more in the finished branch, and six more in the final check. Every run is in [AI_WORKFLOW_LOG.md](AI_WORKFLOW_LOG.md) with its task and outcome. The full story is in [AI_SHOWCASE.md](AI_SHOWCASE.md).

## Testing instructions for judges
Open the demo link. It starts on a real opponent. Change team, map and side at the top; click any icon on the map for the detail. "Self-scout" shows Cloud9 the way an opponent would see it.

The video also shows round lists, combos, rounds to watch and the sealed brief on real matches. Match-level data cannot be published under the data license, so in the hosted demo those views run on made-up matches, marked "Example". Everything else in the demo is real. To see them with real matches, follow "Rebuild from the source data" in the README with the public GRID starter data.

## Video
File: `qtfy-launch.mp4`, 2:01, 1080p, with voice and sound. Upload `qtfy-launch.srt` next to it for captions. All app footage is the real app.

| Time | What it shows |
|---|---|
| 0:00 | Over 40,000 pro rounds, and every team has habits |
| 0:08 | Pick Sentinels on Lotus; their strongest habits |
| 0:26 | One habit in depth: every round, the time, what happened next, where traps go |
| 0:51 | How they stack a site, and plays they run together |
| 1:11 | Which way their scans go |
| 1:25 | The sealed brief: calls judged against the real match |
| 1:37 | The track record |
| 1:46 | Point it at ourselves |
| 1:55 | Close |

**YouTube title:** QTFY: VALORANT scouting that grades its own homework

**YouTube description:**
Built for the Cloud9 x JetBrains "Sky's The Limit" Hackathon 2026, Category 1 (VALORANT scouting). QTFY finds what an opponent does more than other teams, shows the rounds behind it, and tests its own calls on later matches.
QTFY isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
