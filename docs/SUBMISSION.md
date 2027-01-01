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
There's a scene in Moneyball that every data person remembers. The scouts argue about which players *look* like winners. Then Peter Brand walks in with the numbers.

For my last hackathon project, [VLML](https://kennethadriann.github.io/vlml/), I built the data layer and let AI be Peter Brand. I'm an analytics engineer and I play VALORANT, so that was my dream project.

But one question kept bugging me.

**What if Peter Brand is wrong?**

He walks in, he has a laptop, he sounds sure. So does every scouting report. "They love this setup." "They always stack A." Says who? Out of how many rounds? And the last ten times somebody said that, did it happen?

Nobody keeps score.

A coach has minutes before a match, not hours. No note is better than a confident wrong one.

So I didn't build a smarter Peter Brand. **I built one that has to show his track record.**

The name comes from `QUALIFY`, the SQL keyword that filters results after the math is done. That's the whole idea: every insight has to qualify before a coach sees it. Say it like "sci-fi".

## What it does
Pick an opponent, a map and a side. Here's a real one: Sentinels, defending Lotus.

> Vyse puts Razorvine down from C Bend in **53 of 137 rounds**. That's 39%. Other teams: 14%. **Sure.**
> *Look for Razorvine from C Bend before you commit.*

That's the product. What they do, how often, compared with everyone else, how much to trust it, and what to do about it. No heatmap to decode.

The same board answers the rest of the questions a coach would ask:

- **Where do their traps go?** Shown next to where Cloud9 likes to plant.
- **When are they stacking?** When Raze throws Paint Shells early from A Main, Sentinels had three or more players on A in 16 of 19 rounds. Usually it's 38%.
- **Which way do they scan?** Where Sova and Fade stand, and where they usually aim.
- **Who do they play now?** So nobody prepares for an agent they dropped.
- **What can they read about us?** Same board, pointed at Cloud9. This one stings a little. It's supposed to.

Then there's my favorite part: **the sealed brief.**

Pick a past Cloud9 match. QTFY writes the brief it would have given you that morning, using only earlier games. You read the calls. You press Reveal. Each one turns right or wrong, right in front of you.

Most tools show you their best guess. This one shows you its report card.

With the match data on the coach's own machine, you can also open any number and see every round behind it, plus the skills players use together within five seconds of each other. In the public demo, those views and the sealed brief use made-up matches marked "Example", because the data license doesn't allow publishing match-level data. The rest of the demo is real.

## How we built it
Last time I said the data model is the product. I still believe that.

**The data.** GRID's event feeds go into DuckDB: 40,530 pro rounds and about 1.4 million skills used. Every metric is defined once, in SQL. If a number shows up in two places, it's the same number.

**The value of a skill.** At any moment in a round, a model estimates who's likely to win. So we can ask: after this skill, did their chances go up more than in similar moments without it? That matters, because retake utility always looks bad. Those rounds were already being lost.

**The words.** No chatbot writes the advice. Every sentence comes from a fixed template filled with real numbers. In VLML, I argued that conversation beats a dashboard. For exploring, I still think so. But minutes before a match, a coach needs the same question to get the same answer every time.

**The team.** Me and two AI agents, and **one of them ran the other.** I talk to Claude Code. Claude Code writes a spec, calls JetBrains Junie from the command line, gets the work back, tests it, and logs the result. Claude Code owned the data model and the statistics. Junie built most of the screens and tests, then reviewed the code and found real bugs in the statistics.

Peter Brand got an intern. Then the intern started correcting his math.

## Challenges we ran into
**QTFY failed its own test.**

The first version had a confident label for its strongest habits. It looked great. Then we hid the newer games and checked.

In the newer games, those habits showed up **a lot less often** than we'd promised.

The habits were real. The confidence wasn't. I had built exactly the thing I was complaining about.

So I threw the labels out and we started over. Now QTFY has to call a habit before the match, using only earlier games, and then see if it was right. "Sure" has to be earned.

**We were missing most of the traps.** We only counted skills used after the round starts. But 89% of Trapwires go down before that. A scouting tool that can't see traps is not a scouting tool. Fixed.

**The data doesn't know where a smoke lands.** It knows where the player stood and where they aimed. We could have guessed and drawn a nice circle on the map. Instead, QTFY says "from", and tells you what it doesn't know.

## Accomplishments that we're proud of
**It keeps score.** QTFY went back through two seasons of pro matches. Before each one, it wrote down what it expected, using only earlier games. Then it checked what really happened. That's how a habit earns the word "Sure". The full results are in the [methodology](https://github.com/kennethadriann/qtfy/blob/main/docs/METHODOLOGY.md).

**The misses are on the screen.** In the sealed brief, wrong calls sit right next to the right ones. That's the part I'm proudest of.

**It fits in a coach's two minutes.** About 1.4 million skills used, boiled down to a few habits, each with what to do about it.

## What we learned
- **A good story isn't a finding.** "They always leave this site open" sounds amazing in a scouting report. Then we checked. It's mostly the map, not the team. So we don't claim it.
- **Nobody's utility is magic.** One team's version of a skill is almost never measurably better than another's. What gives a team away is how often they use it, and from where.
- **"No clear effect" is an answer.** Most habits don't swing rounds on their own. Saying so makes the ones that do worth listening to.
- **Plain words are harder than charts.** "53 of 137 rounds" beats a heatmap when you have two minutes.
- **The right person still matters.** Peter Brand didn't replace the scouts, and QTFY doesn't replace the coach. It tells them which notes to trust. They decide what to do.

## What's next for QTFY
- **Smoke landing spots.** The early estimates look promising. They ship when they've been checked against video, not before.
- **Filters for players and patches.** Teams change. The scouting should keep up.
- **An Operator view.** Because everyone wants to know where the Op is.

Same rule for all of them: qualify first, then show the coach.

**Every team has a tell. QTFY tells you which ones to trust.**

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
No login needed. Open https://qtfy.kennn.cc

1. It opens on a real opponent: Sentinels, defending Lotus. "Know these first" shows their strongest habits and what to do about each one.
2. Click any agent icon on the map. The black panel below the map shows the numbers behind that habit.
3. Keep scrolling: where their traps go, who they play now, their usual scans, and how they stack sites.
4. Scroll back up and change the team, the map, or Attack/Defense. (Site stacks only show on Defense.)
5. Open "Sealed brief". Read the calls, then press Reveal to see which ones were right and wrong.
6. Open "Self-scout" to see Cloud9 the way an opponent would.
7. Open "Method" to see how every call gets tested, and what our own tests proved wrong.

Anything marked "Example" uses made-up matches: the sealed brief, round lists, combos and rounds to watch. The data license doesn't allow publishing match-level data. Everything else is real.

To see those views with real matches, follow "Rebuild from the source data" in the README, then run "make app": https://github.com/kennethadriann/qtfy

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
