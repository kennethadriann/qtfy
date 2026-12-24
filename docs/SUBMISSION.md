# Submission drafts

Check the judging page for final field names and limits before pasting. Deadline: Jan 12, 2027, 11:00am PT.

## Tagline
Scouting that grades its own homework.

## Devpost text

**Inspiration.** Every scouting tool can tell a coach what a team does. Few say how often that kind of advice turned out to be right. A coach has minutes, not hours, so a confident wrong note is worse than no note.

**What it does.** QTFY finds what a VALORANT team does more than other teams: which utility, from which spot, on which side, in how many rounds. Traps set before barriers drop count too. Each habit has a confidence label and its sample size. Then it does something we wanted as coaches: the **Sealed Brief**. Pick a past Cloud9 match, read the brief QTFY would have written using only earlier games, press Reveal, and watch each call turn right or wrong.

**Does it work?** Across 1,993 past team-games, "Sure" calls beat a generic scouting report 74% of the time and "Fairly sure" calls 59%. When QTFY said 64%, it happened 65% of the time.

**How we built it.** GRID event feeds go into DuckDB, where every metric is defined once in SQL. A win-probability model trained on whole-series splits (AUC 0.83 on held-out series) prices live utility. A React app reads only aggregate files. Claude Code owned the data model and the statistics. JetBrains Junie built bounded pieces from written specs: the feed tests, the win-probability module, the export, the scout board, the Sealed Brief and independent reviews. Every Junie run, its cost and what we changed afterwards is logged in the repo.

**Challenges.** Our first confidence labels were wrong. Habits marked "sure" showed up in 36% of rounds in older games but only 23% in newer ones, so we rebuilt the labels around forecasts tested on later matches. We were also missing most traps, because we only counted utility after barriers drop, and two maps had shifted callout names.

**What we learned.** Some good stories did not survive testing. "They leave this site open" turned out to be mostly the map, not the team, and the app says so. Team-specific utility impact is mostly noise, so we never claim it.

**What's next.** Player and patch filters, an Operator view, and a brief that updates itself as new matches arrive.

## Video script (under 3 minutes)

| Time | On screen | Say |
|---|---|---|
| 0:00 | Sealed Brief, still sealed | "This is the brief we'd have handed Cloud9 the night before a real match. It only knows earlier games. Let's see if it was right." |
| 0:15 | Press Reveal, calls flip | Let it play. Then read one hit and one miss aloud. "It got this one wrong. We show that too." |
| 0:40 | Scorecard tile | "Across almost two thousand past team-games, our "sure" calls beat a generic report 74% of the time." |
| 0:55 | Scout board, G2 on Haven, defense | "Here's what a coach opens on Monday. What they do, from where, in how many rounds, and how sure we are." Click a marker. |
| 1:25 | Trap map and line-up tiles | "Where their traps go against where we plant. And who they play now, so nobody prepares for an agent they dropped." |
| 1:45 | Rounds to watch | "Six rounds worth watching: three where it worked, three where it got beaten." |
| 2:00 | Self-scout | "Point it at ourselves and see what opponents can read." |
| 2:15 | Method, then the workflow log | "Our first labels failed their own test, so we rebuilt them. Claude Code owned the statistics, Junie built from written specs, and every run is logged." |
| 2:45 | Scout board | "QTFY. Every team has a tell." |

Record on the machine that holds the data: match-level views only load in the local dev server.
