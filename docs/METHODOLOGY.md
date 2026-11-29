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
_TBD (Week 2)._ Features: alive counts, loadout/economy, time left, spike state, side, map.

## Utility impact score
_TBD (Week 3)._ Δ win probability in the ~10 s after a cast vs. matched situations without that cast.

## Confidence labels
_TBD._ 🟢 solid / 🟡 maybe / 🔴 too few rounds — thresholds on sample size and interval width.
