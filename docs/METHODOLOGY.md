# QTFY Methodology

_Living document — updated as each metric lands._

## Data
GRID VALORANT event feeds from the Cloud9 starter repo (loaded locally, never redistributed). Only aggregate results ship with the app.

### Load & sanity checks (full corpus, 2026-11-29)
| | |
|---|---|
| Series / games / rounds | 856 / 2,081 (1,983 valid) / 42,598 |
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

Calibration: predicted vs observed win rate agrees within ~2 pts in every decile (`app/data/winprob_metrics.json`). Spot checks: 5v4 pre-plant 75.6% predicted / 74.5% observed; post-plant 1v1 67.3% / 66.0%.

**Downstream use:** `fct_winprob` holds a 5-fold *out-of-fold* prediction for every state (grouped by series), so utility-impact deltas are never computed from in-sample predictions. Per the data license, the model is used only inside this project during the hackathon.

## Zones
Cast positions (supplement 3D position when available, else GRID caster position) are mapped to the nearest valorant-api callout (`models/40_zones.sql`; median distance 7.9 m). For damaging utility, victim positions give a landing-zone proxy (`fct_ability_hits`). Non-damaging utility has no landing point in the data, so zones read as **"cast from"**.

**What the data does and does not record.** GRID logs every cast as a `player-used-ability` event, damaging or not (e.g. 34k Omen Shrouded Steps, 131k Omen smokes). The supplement adds the caster's exact 3D position and aim at that moment. What is missing for non-damaging utility is where it *lands*: where a smoke blooms, a flash pops, or a teleport ends. The insight text is written to match:
- Every sentence says "**from** {zone}", including on defense, because lineups land somewhere else.
- Movement abilities (Shrouded Step, From the Shadows, Tailwind, Updraft, Blast Pack, Gatecrash, Rendezvous, High Gear, Light Speed, Dimensional Drift) say "**starts** … from {zone}" and the advice states that the destination is not in the data.
- Timing comes from the data, not from the template: the median time of the first cast per round, after barriers drop ("right as barriers drop" when ≤ 5 s).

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

## Confidence labels (defined once in `models/60_mart_utility.sql`)
| Label | Usage claim ("32/41 rounds") | Usage edge vs league | League impact | Team impact (shrunk) |
|---|---|---|---|---|
| 🟢 solid | ≥ 20 rounds with agent | ≥ 20 rounds and \|z\| ≥ 2.5 | ≥ 200 cast-rounds and 95% CI excludes 0 | ≥ 20 cast-rounds and shrunk 95% CI excludes 0 |
| 🟡 maybe | ≥ 8 rounds | ≥ 8 rounds and \|z\| ≥ 1.5 | ≥ 50 cast-rounds | ≥ 10 cast-rounds |
| 🔴 too few | otherwise | otherwise | otherwise | otherwise |


## From numbers to coach language (`export/insights.py`, mirrored in `app/src/data.ts`)
Every card answers three questions: **the habit**, **does it matter**, and **what to do**.

| Concept | Rule |
|---|---|
| How often (words) | ≥ 60% of rounds "almost always" · 35–60% "often" · 15–35% "sometimes" · < 15% "occasionally (more than other teams do)". "Expect" is never used below 50%. |
| Does it matter | League-wide worth of that ability from that spot. **No real effect** if under 1 pp or the 95% interval crosses zero; otherwise "slightly" (< 2.5 pp), "clearly" (< 5 pp), "strongly". Shown in rounds, not percentage points: worth *w* ≈ "1 extra round won for every 1/*w* rounds they use it". |
| Viewer's side | Opponent view: helps the caster = "good for them". Self-scout: = "good for you". |
| How sure (🟢/🟡/🔴) | The weaker of (a) the habit's usage-edge confidence and (b) the worth claim's confidence. A "no real effect" claim is 🟢 only with ≥ 200 league cast-rounds. Separate from how often. |
| Ranking of "3 things to know" | habit strength (usage z) × (0.25 + real effect, capped at 3 pp) × confidence weight, one card per ability, per side. A real effect outranks a bigger habit that does nothing. |
| Excluded | Spawn casts (round-start buffs and lineups from spawn), buy-phase casts. |

**Why most cards say "no real effect".** About 1 in 10 well-sampled habit cells shows a league-wide effect of ≥ 1 pp that is clearly non-zero. Lengthening the window does not change that: significant cells were 429 / 420 / 432 at 10 / 20 / 30 s, while the median standard error grew 1.8 → 2.5 → 3.0 pp. The 10-second window stays. Saying "don't over-prepare for it" is a real, useful scouting answer.

**Landing view.** The export picks a main-VCT opponent, map and side whose top card has a real effect (`index.json → featured`).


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
