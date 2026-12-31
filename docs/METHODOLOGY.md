# QTFY Methodology

_Living document — updated as each metric lands._

## Data
GRID VALORANT event feeds from the Cloud9 starter repo (loaded locally, never redistributed). Only aggregate results ship with the app.

### Load & sanity checks (full corpus, 2026-11-29)
| | |
|---|---|
| Series / games / rounds loaded | 856 / 2,081 (1,983 valid) / 42,598 |
| Used in the app (valid games on maps with enough data) | 817 / 1,980 / 40,530 |
| Ability casts | 1,404,590 (99.6% joined to the 3D/aim supplement) |
| Team-games where parsed round wins ≠ final score | 1 game (series 2938651, GRID `valid: false`, map restarted mid-game) |
| Rounds with no winner | 44 (0.1%; remade/abandoned rounds) |
| `meta/games.csv` games missing from parse | 0 |

**Modelling set:** games with `valid = true`, rounds with a winner. Rolled-back games (`series-!started-game`) are dropped at load.

## Round-state win probability
**Unit:** every live in-round event (2.64M states, 40,595 rounds, 817 series). Perspective = attacking team (`models/30_round_state.sql`).

**Features:** attackers/defenders alive, alive difference, loadout value of *living* players per side (k credits), seconds since buy phase ended, spike planted, seconds since plant, map (one-hot).

**Model:** gradient-boosted trees (`HistGradientBoostingClassifier`) with monotonic constraints, so more of your players alive or more of your loadout alive can never lower your win %. Baseline: logistic regression on alive counts + plant.

**Validation:** 20% of *series* held out (no match appears in both train and test).

| Held-out (164 series, 526k states) | Log loss | Brier | AUC | ECE |
|---|---|---|---|---|
| Baseline (alive + plant) | 0.532 | 0.182 | 0.788 | 0.018 |
| **Main model** | **0.492** | **0.166** | **0.832** | **0.015** |

Calibration: predicted vs observed win rate agrees within 2.5 points in every tenth of the range (`app/data/winprob_metrics.json`). Spot checks: 5v4 pre-plant 75.6% predicted / 74.5% observed; post-plant 1v1 67.3% / 66.0%.

**Downstream use:** `fct_winprob` holds a 5-fold *out-of-fold* prediction for every state (grouped by series), so utility-impact deltas are never computed from in-sample predictions. Per the data license, the model is used only inside this project during the hackathon.

## Zones
Cast positions (supplement 3D position when available, else GRID caster position) get a callout name in `models/40_zones.sql`: the site when the caster stands inside that site's plant area (the box holding 90% of real plants), otherwise the nearest valorant-api callout. For damaging utility, victim positions give a landing-zone proxy (`fct_ability_hits`). Non-damaging utility has no landing point in the data, so zones read as **"cast from"**.

**Correction (2026-12-25).** On Pearl and Sunset the published callout points mark the *corner* of each area, not its centre, so most labels were shifted. `scripts/fix_callouts.py` replaces them with points placed by hand on the minimap. The site rule above fixes casts made on site that used to read as Main or Back.

**What the data does and does not record.** GRID logs every cast as a `player-used-ability` event, damaging or not (e.g. 34k Omen Shrouded Steps, 131k Omen smokes). The supplement adds the caster's exact 3D position and aim at that moment. What is missing for non-damaging utility is where it *lands*: where a smoke blooms, a flash pops, or a teleport ends. The insight text is written to match:
- Every sentence says "**from** {zone}", including on defense, because lineups land somewhere else.
- Movement abilities (Shrouded Step, From the Shadows, Tailwind, Updraft, Blast Pack, Gatecrash, Rendezvous, High Gear, Light Speed, Dimensional Drift) say "**starts** … from {zone}" and the advice states that the destination is not in the data.
- Timing comes from the data, not from the template: the median time of the first cast per round, after barriers drop ("before barriers drop" for set-ups, "right as barriers drop" when ≤ 5 s).

## Utility impact score (`models/50_utility_impact.sql`)
For each live-phase cast (1,016,128 casts):

- **Δ10** = caster-team win probability 10 s after the cast − at the cast (ASOF join on out-of-fold WP; if the round ends inside the window the result 1/0 is used).
- **Expected Δ10** = mean Δ10 of *non-cast* moments in the same context: map × attackers alive × defenders alive × spike planted × 15 s time bucket. Thin map buckets (<1,000 states) fall back to the all-maps bucket.
- **Impact** = Δ10 − expected Δ10.

This removes the classic confound: retake utility *looks* bad in raw win rates because those rounds were already being lost. Example: Astra Stars, raw −0.51 pp → adjusted −0.19 pp. Context baselines are ≈0 on every well-covered map (|E[Δ10]| ≤ 0.02 at 5v5 round start), a check that the WP model is unbiased over time. Summit (3 series) failed this check (+0.12) and is excluded (maps need ≥ 20 series).

## What is measurable (and what is not)
Team × map × side × ability × zone cells (`models/60_mart_utility.sql`). Uncertainty is clustered by round. Comparing the spread of team-vs-league differences with pure sampling noise (cells with ≥ 20 cast-rounds, ≥ 40 rounds):

| Level | Impact: observed var / noise var (×10⁻⁴) | Usage: observed var / noise var (×10⁻⁴) |
|---|---|---|
| Zone | 7.9 / 8.2 | **127.2 / 21.8** |
| Ability (all zones) | 8.9 / 8.6 | **87.2 / 30.0** |

- **Usage tendencies are real.** Teams differ in *what they use and where* far beyond noise. This is the scouting "tell". Usage denominators are rounds where the team fielded the agent that owns the ability, so "plays Viper more" does not count as a utility habit.
- **League-wide impact per ability × zone is measurable** (hundreds to thousands of cast-rounds per cell).
- **Team-specific impact is mostly noise** (between-team SD ≈ 0.1 pp per zone, 0.6 pp per ability). Every team's impact is shrunk toward the league mean (empirical Bayes, τ² estimated per level by method of moments), and QTFY almost never claims a team-specific impact effect. It says "they do X a lot; league-wide, X from there is worth Y", not "their X wins them Y%".

## Traps count before the round starts
Most defensive set-up utility goes down in the buy phase: 93% of Shear, 89% of Trapwire and Turret, 74% of Cyber Cage. The first version counted live casts only and missed them. Now the 13 set-up abilities in `ref_setup_abilities` count in both phases for **how often**. Win probability starts when barriers drop, so a set-up is **never given a value in rounds**: the card says so (`worth = setup`).

## Forecasts and confidence labels (`models/70_forecast.sql`)
A label answers "will they do it again?", so it is set by a forecast that was tested on matches it never saw.

- **Forecast** = (rounds with the habit + 30 × other teams' rate) / (rounds played with the agent + 30).
- **Strict:** the team's history and the other teams' rate use only games that started before the match being forecast.
- **A call is right** when the match lands closer to our forecast than to other teams' rate. In plain words: did scouting beat a generic report?

| Label | Rule | Past calls tested | Right |
|---|---|---|---|
| Sure | ≥ 20 points above other teams, seen in ≥ 75% of games, agent fielded in the last 3 games | 1,125 | **74%** |
| Fairly sure | ≥ 10 points above, seen in ≥ 50% of games, agent recent | 6,041 | **59%** |
| Don't lean on it | anything else | not called | |

Calls are capped at five per side, one per ability, across 1,993 past team-games. Another 2,756 calls could not be tested because the team did not field that agent (or for under 5 rounds). They are reported, not hidden.

| We said | It happened | Forecasts |
|---|---|---|
| 24% | 23% | 18,875 |
| 44% | 44% | 3,542 |
| 64% | 65% | 1,135 |
| 84% | 85% | 399 |

**Limits.** The thresholds were chosen on the same history they are scored on, though each forecast is strictly out of sample. Calls within one match are not independent. High forecasts include things most teams do.

**Impact confidence** is separate: league impact is Sure with ≥ 200 cast-rounds and a 95% interval that excludes 0, Fairly sure with ≥ 50.

## Match plan (`models/80_match_plan.sql`)
- **Traps per site:** share of defense rounds, last 5 games, with at least one sentinel trap, camera or turret placed from that site area before barriers drop or in the first 20 s. The "other teams" line leaves the team itself out, here and for stacks.
- **The open site is mostly the map, not the team.** The least-trapped site stayed least trapped in the next game 79% of the time (942 games, chance about 40%). But simply naming the site *every* team leaves lighter scores 81%. So the app shows the league line and says when a gap is normal for the map.
- **Going away from the traps** (rounds with a plant, ≥ 60% of pre-round set-up utility on one site): attackers won 72.6% planting elsewhere against 69.8% planting into it (18,327 rounds). Better on 10 of 12 maps, level on Split, worse on Breeze. A lean, not proof: teams choose where to go.
- **Line-up:** agents over the last 3 games on a map, with how many of those games each played. Maps with fewer than 2 games are left out, so no published line-up or trap rate rests on one game. Only the season is published, not a date. Agents not fielded in the last 3 games on a map are listed as dropped, and habits that depend on them are never called.

## From numbers to coach language (`export/insights.py`, mirrored in `app/src/data.ts`)
Every card answers three questions: **the habit**, **does it matter**, and **what to do**.

| Concept | Rule |
|---|---|
| How often (words) | ≥ 60% of rounds "almost always" · 35–60% "often" · 15–35% "sometimes" · < 15% "occasionally (more than other teams do)". "Expect" is never used below 50%. |
| Does it matter | League-wide worth of that ability from that spot. **No real effect** if under 1 pp or the 95% interval crosses zero; otherwise "slightly" (< 2.5 pp), "clearly" (< 5 pp), "strongly". Shown in rounds, not percentage points: worth *w* ≈ "1 extra round won for every 1/*w* rounds they use it". |
| Viewer's side | Opponent view: helps the caster = "good for them". Self-scout: = "good for you". |
| How sure | The weaker of (a) the habit's forecast label and (b) the worth claim's confidence. For set-ups only (a), because no worth is claimed. A "no real effect" claim is Sure only with ≥ 200 league cast-rounds. Separate from how often. |
| Ranking of "3 things to know" | habit strength (usage z) × (0.25 + real effect, capped at 3 pp) × confidence weight, one card per ability, per side. A real effect outranks a bigger habit that does nothing. |
| Excluded | Spawn casts (round-start buffs and lineups from spawn). Buy-phase casts of anything that is not a set-up ability. |

**Why most cards say "no real effect".** About 1 in 10 well-sampled habit cells shows a league-wide effect of ≥ 1 pp that is clearly non-zero. Lengthening the window does not change that: significant cells were 429 / 420 / 432 at 10 / 20 / 30 s, while the median standard error grew 1.8 → 2.5 → 3.0 pp. The 10-second window stays. Those cards now say what they are still good for: reading where a player is.

**Two games or more.** A map is published for a team only when it has 2 or more games there, and a habit only when its agent was fielded in 2 or more of them. A single game would be a match result, which stays on the local machine.

**Landing view.** The export picks a main-VCT opponent, map and side whose top card has a real effect or is a set-up, on a view where the line-up, traps, scans and stack signals all have data (`index.json → featured`). Choosing a team or map keeps the current map and side when they have headline habits, and otherwise opens the nearest view that does.


## Tells spike (review #2, step 1, `analysis/tells_spike.py`)
**Question:** does a team's early utility (first 25 s) reveal its hidden setup?
- Defense setup: site with ≥ 3 alive defenders 30 s after barriers drop (52% of rounds are "spread").
- Attack setup: plant site (32% of rounds have no plant).
- Tell: P(setup | cue) ≥ 60% and ≥ 25 points above P(setup | no cue), n ≥ 8 cue rounds.

**Backtest** (learn on each team's older 70% of games, test on its newer 30%):

| | Claimed on train | Hit on newer games | Same setup anyway (base rate) |
|---|---|---|---|
| Attack tells | 66–72% | **51%** | 33–35% |
| Defense tells | 65–66% | 15–30% | 20–29% |

- **Attack tells are real**: about +16 points over the base rate on unseen matches. But in-sample claims are ~20 points too high, so displayed probabilities must be shrunk.
- **Defense tells do not replicate**: no better than the base rate.
- Coverage is low: a learned tell fires in ~4% of team-rounds.
- Per-tell counters have 3–9 rounds per option: too few to claim.

## Why the labels changed: the first version failed this test (2026-12-25, `analysis/coach_backtest.py`, `analysis/habit_backtest.py`)
Learn on each team's older 70% of games, test on its newer 30%. Gap = team minus league on the same map.

**Coach questions, per team × map.** Pass rule fixed in advance: slope of test gap on train gap ≥ 0.3 with a 95% CI above 0, ≥ 20 claims, ≥ 70% of claims keep their direction. **None of the 10 metrics passed.** Closest: rush share (slope 0.43, 59% keep direction) and plant time (0.31, 61%). Pooling each team's maps (exploratory, added after seeing the first result) helps: plant time (slope 0.54, 82% keep direction), retake win (0.43, 85%) and first duel won on attack (0.38, 71%) then meet the rule, though the last two may just reflect team strength.

**Shipped utility habits**, using the app's own card rule ("more than league"):

| Label | Split | Claims | Claimed (league) | On unseen games (league) | Gap kept | Still above league |
|---|---|---|---|---|---|---|
| solid | newer 30% | 1,071 | 36% (15%) | 23% (15%) | 39% | 67% |
| solid | random 30% | 1,324 | 36% (15%) | 26% (15%) | 53% | 76% |
| maybe | newer 30% | 1,375 | 32% (17%) | 21% (16%) | 33% | 61% |
| maybe | random 30% | 1,701 | 31% (17%) | 23% (16%) | 48% | 69% |

Habits are real on average but overstated. About half the gap disappears even with no time difference, so most of the loss is an overconfident label: it treats rounds within a match as independent and keeps only the cells that stand out. Teams changing over time costs a further ~15 points. This is why the labels were rebuilt around strict forecasts (see above).

## The rounds behind a habit

Every "N of M rounds" opens to the exact list: opponent, date, round, score before it, whether it was won, and the time of the first cast.

- **Same rows as the number.** The list and the percentage both read `fct_round_ability`. Checked over all 27,704 habits the app can show: the list length equals the count every time.
- **Time on the round timer.** 100 seconds minus the seconds since barriers dropped. The feed's own clock agrees to within a second on 90% of live casts. The timer is hidden after a plant, so those say "After plant". Set-up utility placed in the buy phase says "Setup".
- **Time into the map** counts from the start of the first round, so it is approximate: broadcasts add breaks and replays.
- **Local only.** Round rows are finer than the data license lets us publish. They stay in `build/local/`, and only the dev server can read them. The public app shows the typical time from the aggregates.

### What happened next (`models/85_what_next.sql`)
For every round behind a habit: the next enemy kill after the first cast, who got it, whether it was first blood, whether the spike went down after it, and who won.

- Set-up casts go down before anyone can fight, so "after" starts when barriers drop for those.
- First blood is counted only in rounds where nobody had died before the skill. Rounds with no kill after it are left out, and the app says how many.
- Even is 50%: across all teams, first blood splits exactly in half, and the team that gets it wins 71% of rounds.
- This is what followed, not proof that the skill caused it. The app says so.

## Combos (`models/87_combos.sql`, `analysis/combo_backtest.py`)
Two or three skills used by different agents of one team within 5 seconds of each other, each with the spot it was used from. Movement skills, spawn spots and buy-phase casts are left out.

Shown only when a team did it in at least 6 rounds and in half or more of the games where it had those agents, and when our forecast is at least 10 points above other teams. The bar comes from judging each combo on earlier games only (the backtest needs 4 earlier rounds):

| Two-skill combos, forecast above other teams by | Tests | We said | Happened | Other teams | Closer than the generic number |
|---|---|---|---|---|---|
| 20+ points | 112 | 29% | 31% | 6% | 71% |
| 10 to 20 points | 1,522 | 18% | 17% | 5% | 58% |

Smaller gaps lost to the generic number, so they are not shown. Combos link several skills, which is finer than the level the data license lets us publish, so they stay in `build/local/` like the round lists.

## Stacks (`models/88_stacks.sql`, `analysis/stack_backtest.py`)
A stack is 3 or more of the 5 defenders around one site 10 seconds after barriers drop. Positions come from the last snapshot at most 5 seconds before that, with all five alive (28,903 of 42,598 rounds).

**Skills that give a stack away.** A skill used by the 10 second mark, in 12 or more rounds, whose stack rate on one site is at least 20 points above the team's usual, after pulling it toward the usual by 8 rounds. Judged on later games only:

| | Stacked that site |
|---|---|
| Rounds with the skill | 59% (581 rounds, 31 teams) |
| The team's usual rate, from earlier games | 40% |
| Same games, rounds without the skill | 26% |

The gap over the usual rate is 19 points (95% interval 14 to 24, resampling whole games). It also holds when the skill was used in a different area from the stack, so it is not only the caster standing there. Our own number runs a little high: we said 65%.

**It fades fast.** At 30 seconds the same signals give 36% with the skill and 31% without. That agrees with the earlier spike above, where defense tells at 30 seconds did not hold up. The app therefore calls this an early read that only helps a fast hit. The 20 point bar was chosen after seeing that 10 to 20 point gaps faded, so treat the exact 59% as slightly flattering.

## Usual scans (`models/86_scan_aim.sql`, `analysis/scan_backtest.py`)
For Sova's Recon Bolt and Fade's Haunt: where they stand and the way they usually aim. One main direction per existing habit (team × map × side × ability × zone), so it stays an aggregate and can be published.

- **Direction only.** The feed has the caster's exact position and aim. It does not record where a scan lands or who it reveals, and both skills fly in an arc, so the app draws an arrow and never a landing spot.
- **Main direction.** The first scan of each round from that zone; the direction with the most of the team's other scans within 15 degrees. The share is pulled toward other teams' share from the same zone by 8 rounds.
- **Shown only** from 8 scans in 2 or more games, when both that share and the plain share are 60% or more.

Judged on later games only (main direction from earlier games, then the next game's scans within 15 degrees of it):

| | Scans tested | We said | Happened | Other teams, same zone |
|---|---|---|---|---|
| Fade Haunt, called at 60%+ | 3,543 | 82% | 80% | 68% |
| Sova Recon Bolt, called at 60%+ | 6,176 | 80% | 77% | 66% |

Other teams aim the same way two times in three, so much of this is how the map is played. The app shows their rate next to the team's.

**Smokes, tested but not in the app (`analysis/smoke_spike.py`).** Omen's aim lines cross at the same points in unseen games (58 to 73% of smokes, against 10 to 18% by chance), so landing spots can be estimated. How far he places a smoke is not recorded and the estimate has not been checked against video, so it is not shown. Clove and Astra place smokes on a map screen, so their aim says nothing.
