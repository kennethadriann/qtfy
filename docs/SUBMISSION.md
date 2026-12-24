# Submission pack

Deadline: Jan 12, 2027, 11:00am PT (Jan 13, 3:00am Manila). Requirements read from the [rules](https://cloud9.devpost.com/rules) and [submission specifics](https://cloud9.devpost.com/details/submission-specifics) on 2026-12-25.

## Checklist

| Needed | Status |
|---|---|
| Category 1 (VAL/GC) selected on the form | Ken |
| Public GitHub repo, MIT license showing in the About section | https://github.com/kennethadriann/qtfy (private; Ken makes it public) |
| Working demo link, free to use until Feb 3, 2027 | https://qtfy.kennn.cc (locked to Ken's login; Ken unlocks it) |
| YouTube video, public, under 3 minutes | Film ready (2:01); not uploaded yet |
| Text description | Below |
| Methodology write-up | Below (short), [METHODOLOGY.md](METHODOLOGY.md) (full) |
| JetBrains tooling explanation | Below (short), [JETBRAINS_TOOLING.md](JETBRAINS_TOOLING.md) (full) |
| Bonus prize link: Best AI-Powered Workflow Story | [AI_SHOWCASE.md](AI_SHOWCASE.md) |

## Name and tagline
**QTFY** (say it like "sci-fi"): every team has a tell.

**Elevator pitch:** VALORANT scouting that grades its own homework. QTFY shows coaches what an opponent does more than other teams, in how many rounds, and how often calls like it came true.

## Text description

### Inspiration
Every scouting tool can tell a coach what a team does. Few say how often that kind of advice turned out to be right. A coach has minutes, not hours, so a confident wrong note is worse than no note.

### What it does
Pick an opponent, a map and a side. QTFY answers what a coach asks before a match:

- **What do they do more than other teams?** Their strongest utility habits, on the map, from which spot and in how many rounds. Traps set before barriers drop count too.
- **Where do their traps go, and where do we like to plant?** Side by side, per site.
- **How do they stack sites?** Which early skill gives away that three or more defenders are on one site.
- **Which way do their scans go?** Where Sova and Fade stand and the direction they usually aim.
- **Who do they play now?** So nobody prepares for an agent they dropped.
- **What can they read about us?** The same board pointed at Cloud9.

Every habit shows its sample size, how other teams compare, and a plain confidence label: Sure, Fairly sure, or Don't lean on it.

With the match data on the coach's own machine, QTFY goes deeper:

- **Every round behind a habit:** opponent, round, time on the round timer, and what happened next (first blood, plant, round won).
- **Plays they run together:** skills two or three players use within five seconds of each other.
- **The sealed brief:** pick a past Cloud9 match, read the brief QTFY would have written from earlier games only, press Reveal, and watch each call turn right or wrong.

### Does it work?
We tested calls only on games played after the ones they were learned from.

- "Sure" calls beat a generic scouting report 74% of the time and "Fairly sure" calls 59%, across 1,993 past team-games.
- When QTFY said 64%, it happened 65% of the time.
- The cut-offs for the labels were chosen on the same history, so expect real results to be slightly lower.
- Stack signals came true 59% of the time, against the team's usual 40%. They fade by 30 seconds, and the app says so.

### How we built it
GRID event feeds go into DuckDB, where every metric is defined once in SQL. A win-probability model, tested on whole series it never saw (AUC 0.83), measures what each skill is worth. A React app reads small aggregate files. Claude Code owned the data model and the statistics. JetBrains Junie built bounded pieces from written specs and reviewed the code. The fun part: we ran Junie from inside Claude Code. One script lets Claude Code hand Junie a spec, get back the diff and the cost, test it, and log the result.

### Challenges
Our first confidence labels were wrong. Habits marked "sure" appeared in 36% of rounds in older games but only 23% in newer ones, so we rebuilt the labels around forecasts tested on later matches. We were also missing most traps, because we only counted utility used after barriers drop.

### What we learned
Some good stories did not survive testing, so we did not ship them as claims. "They leave this site open" turned out to be mostly the map, not the team. One team's utility is almost never measurably better than another's. And the data shows where a player used a skill, not where it landed, so QTFY never pretends to know.

### What's next
Smoke landing spots, once estimates are checked against video. Player and patch filters, and an Operator view.

### Built with
Junie, Python, DuckDB, SQL, scikit-learn, TypeScript, React, Vite, GRID data

## Methodology (short)
1. **Problem.** Coaches scrub hours of footage to find habits, and cannot tell a real habit from a lucky streak.
2. **Compare with everyone else.** A habit counts only when a team does it more than other teams on the same map and side, in rounds where they had that agent.
3. **Forecast, then test.** Each habit becomes a forecast from earlier games, pulled toward the league rate when there are few rounds. It is scored on the next match. The score sets the label.
4. **Say what it is worth.** The change in win chance 10 seconds after a skill, compared with similar moments without it. If the effect is not clear, the app says "no real effect".
5. **Say what is not known.** Landing spots are not in the data. What followed a skill is not proof the skill caused it.

Data in the app: 40,530 rounds from 817 pro series, 2025 to 2026. Full detail, limits and failed tests: [METHODOLOGY.md](METHODOLOGY.md).

## JetBrains tooling (short)
**Junie CLI** was the build partner, and Claude Code was the one calling it, through `scripts/junie.sh`: 19 logged runs, $18.92 in total. It wrote the win-probability training module, the export layer with its data-license guard, the scout board, the sealed brief, the match-plan, rounds, combos, stacks and scans tiles, and most of the tests. As an independent reviewer it found real bugs in Claude Code's backtests and four more in the finished branch. Every run has its task, cost and outcome in [AI_WORKFLOW_LOG.md](AI_WORKFLOW_LOG.md).

_Ken: add PyCharm or DataGrip here only if you used them._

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
