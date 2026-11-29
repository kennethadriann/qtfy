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

## Utility impact score
_TBD (Week 3)._ Δ win probability in the ~10 s after a cast vs. matched situations without that cast.

## Confidence labels
_TBD._ 🟢 solid / 🟡 maybe / 🔴 too few rounds — thresholds on sample size and interval width.
