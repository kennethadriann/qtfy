# AI Workflow Log

This is the raw log. No polish, bad runs included.

Claude Code plans, writes the specs and checks the work. Junie CLI builds and reviews. `scripts/junie.sh` adds an entry for every Junie run, and the outcome line gets filled in after someone has actually read the changes.

For the story version, read [AI_SHOWCASE.md](AI_SHOWCASE.md).

## 2026-11-29 — Day 1 (Claude Code)
- Scaffolded repo layout, `.gitignore` enforcing the GRID data license (data/, build/, *.zst, *.jsonl, *.duckdb, *.parquet, *.csv; only `app/data/` aggregates allowed).
- Checked installed Junie (26.10.12): `--trust-project` / `--log-prompt-usage` from the original plan do not exist; wrapper uses `--task`, `--output-format=json`, `--json-output-file`, `--skip-update-check`.
- Sparse-checked out the starter data, then moved it to `../stl-hackathon-2026-grid-starter` (outside the repo, `STL_DATA_DIR`) after reading the starter's `AGENTS.md`.
- Profiled one series' schema and found the handoff's "nearly every event has full state" was wrong (~6% full). Partial states still carry all 10 positions, so the design holds; alive comes from kill deltas, round time from timestamps.
- Wrote `pipeline/parse_feed.py` (single streaming pass), `pipeline/load.py` (parallel per-series parquet staging → DuckDB) and `models/10_dim.sql`, `20_fct.sql`, `90_checks.sql`. On 12 series, parsed round winners match the final box score for every team-game.

## Junie run 20261129-144041
**Task:** Write pytest unit tests in tests/test_parse_feed.py for pipeline/parse_feed.py (read that file first; also read pipeline/load.py SCHEMAS for the row fields).

HARD RULE: build every fixture synthetically inside the test (a helper that writes a list of envelope dicts to a .jsonl.zst file in pytest's tmp_path using 'from compression import zstd' with zstd.open(path, 'wt')). Do NOT read, list or open anything in ../stl-hackathon-2026-grid-starter, build/, or any *.zst/*.parquet/*.duckdb outside tmp_path. That data is licensed.

Envelope shape: {id, occurredAt (ISO 'Z'), seriesId, sequenceNumber, events:[{id, type, actor:{type,id,state,stateDelta}, action, target:{...}, seriesState, includesFullState}]}. Players in seriesState live at seriesState.games[].teams[].players[] with id, name, position {x,y}, money, loadoutValue, character {id}.

Cover, one test each:
1. session increments on each grid-started-feed (two sessions in one file).
2. game-started-round sets round_num from target.state.sequenceNumber; phase goes buy -> live (round-ended-freezetime) -> post (team-won-round) on events rows.
3. team-won-round sets winner_team_id (actor.id) and win_type (actor.stateDelta.round.winType) in rounds rows; plant_at set by first player-completed-plantBomb.
4. alive tracking: player-killed-player with target.stateDelta.round.alive=false makes that player's later positions rows alive=False within the round, and alive resets to True after the next game-started-round.
5. games rows come from the last full state that has games; the empty full state on grid-ended-feed must not wipe them.
6. series-!started-game target id appears in rollbacks rows.
7. player-damaged-player: damage_source from actor.stateDelta.round.damageDealtSources[0].source.name and damage_amount from actor.stateDelta.round.damageDealt.
8. parse_supplement flattens interpolated position/view/velocity into x,y,z,view_*,vel_* and keeps in_grid/quality.

Do not modify anything under pipeline/ or models/. If a test reveals a real bug, keep the test, mark it @pytest.mark.xfail(reason='...') and explain the bug in the reason. Do not git commit.
Acceptance: '.venv/bin/python -m pytest -q tests/test_parse_feed.py' exits 0.
**Log:** `docs/junie-runs/20261129-144041.log`
**Session:** `session-261129-144044-1nzs` · **Cost:** $0.37
**Outcome:** Accepted. Reviewed diff: only `tests/test_parse_feed.py` added (266 lines), fixtures are synthetic in `tmp_path`, no licensed data paths, `pipeline/` untouched. 8/8 pass; no parser bugs surfaced. Claude Code kept the parser design; Junie wrote the test harness (`Feed` builder) and cases.

## Junie run 20261129-150116
**Task:** Smoke test of headless mode. Read-only: do not create, modify or delete any file. Run 'source .venv/bin/activate && python --version && python -m pytest -q tests' and report (1) the Python version and the path of the python executable used, (2) the pytest summary line. Do not open anything outside this repository.
**Log:** `docs/junie-runs/20261129-150116.log`
**Session:** `session-261129-150117-fhn7` · **Cost:** $0.12
**Outcome:** Accepted. Headless smoke test passed: 18 s, Junie ran pytest inside `.venv` (Python 3.15.0), changed no files. Confirmed JSON output carries `sessionId`, `changes` and `llmUsage` (per-model cost), so `scripts/junie.sh` now appends session + cost to this log automatically.

## Junie run 20261129-150303
**Task:** Implement the round win-probability model in a NEW file pipeline/winprob.py plus tests in a NEW file tests/test_winprob.py. Always run python via 'source .venv/bin/activate' (numpy, scikit-learn, duckdb, pyarrow are installed there).

LICENSE RULE: do NOT open, query or run anything against build/qtfy.duckdb, build/stage, or ../stl-hackathon-2026-grid-starter. That data is licensed. Tests must build a small synthetic in-memory DuckDB table. I (Claude Code) will run the real training myself.

Input: a DuckDB table fct_round_state (see models/30_round_state.sql for its exact columns). One row per live event; label att_won (bool); perspective = attacking team.

Spec for pipeline/winprob.py:
1. FEATURES (build in one function feature_matrix(df_or_arrow) -> (X: np.ndarray float64, names: list[str])): att_alive, def_alive, alive_diff, att_alive_loadout/1000, def_alive_loadout/1000, round_time_s, post_plant (0/1), since_plant_s (0 when null), plus one-hot map columns for a fixed MAPS list passed in (unknown map -> all zeros). Keep feature names stable.
2. MODELS: (a) baseline = sklearn LogisticRegression on [att_alive, def_alive, post_plant] only; (b) main = HistGradientBoostingClassifier(learning_rate=0.1, max_iter=300, max_leaf_nodes=31, l2_regularization=1.0, early_stopping=True, random_state=42) with monotonic_cst: +1 att_alive, -1 def_alive, +1 alive_diff, +1 att loadout, -1 def loadout, 0 for all others.
3. VALIDATION: GroupShuffleSplit by series_id (test_size=0.2, random_state=42). On the held-out series report for both models: log_loss, brier, roc_auc, ECE (10 equal-width bins), n_rows, n_series; plus a 10-bin calibration table (bin, mean_pred, mean_obs, n) for the main model.
4. OUT-OF-FOLD predictions: GroupKFold(n_splits=5) by series_id; every row gets p_att from a model that never saw its series. Write table fct_winprob(event_id VARCHAR, p_att DOUBLE, fold INTEGER) into the given DuckDB connection (CREATE OR REPLACE; insert via a pyarrow table, not row-by-row).
5. OUTPUT: write metrics + calibration table as JSON to a path argument (default app/data/winprob_metrics.json). Aggregates only: no event ids or per-row values in the JSON.
6. API: def train(con, maps: list[str], metrics_path, sample: int|None=None, seed=42) -> dict (the metrics). If sample is set, sample that many ROUNDS (not rows) by (game_id, round_num) before training. CLI: 'python -m pipeline.winprob [--db build/qtfy.duckdb] [--sample N] [--out app/data/winprob_metrics.json]'; MAPS default = distinct map values from the table, sorted.
7. Docstrings short; no prints except a final metrics summary in the CLI.

tests/test_winprob.py (synthetic only, ~3000 rows across ~60 fake series, label generated from a logistic function of alive_diff and post_plant so the signal is learnable):
- feature_matrix shape/names stable and unknown map -> zero one-hot.
- train() returns metrics for both models; main log_loss <= baseline log_loss + 0.02 on the synthetic data.
- fct_winprob has exactly one row per input event, p_att within (0,1), 5 folds.
- no series appears in more than one fold in fct_winprob (group leakage check).
- monotonicity: holding other features fixed, the main model's p increases (non-strictly) as att_alive goes 1..5.
- metrics JSON contains no 'event_id' string.
Do not modify existing files except: add a 'winprob' target to Makefile running '$(PY) -m pipeline.winprob'. Do not git commit.
Acceptance: 'source .venv/bin/activate && python -m pytest -q tests' exits 0.
**Log:** `docs/junie-runs/20261129-150303.log`
**Outcome:** Accepted. Claude Code wrote the spec (features, monotonic constraints, series-grouped validation, out-of-fold output, aggregate-only JSON) and `models/30_round_state.sql`; Junie implemented `pipeline/winprob.py` (262 lines) + 7 synthetic-data tests and the Makefile target, and adapted to DuckDB 2.0 (`to_arrow_table`). Review: code matches spec; noted that HGB early stopping uses an ungrouped 10% split (affects training only, not the series-held-out metrics). Claude Code then ran it on the real data: held-out log loss 0.492 vs 0.532 baseline, AUC 0.832, ECE 0.015.
**Session:** `session-261129-150304-10hm` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $0.65
**Files changed by Junie:** ~/proj/qtfy/pipeline/winprob.py, tests/test_winprob.py, Makefile

## Junie run 20261129-151507
**Task:** Build the aggregate export layer for the QTFY app: NEW files export/run.py, export/insights.py, tests/test_export.py. Always run python via 'source .venv/bin/activate'.

LICENSE RULE: the app may only receive AGGREGATES (team × map × side × ability × zone level or coarser). Never export event ids, game ids, round numbers, timestamps, player ids or per-round rows. Do NOT open, query or run anything against build/qtfy.duckdb or ../stl-hackathon-2026-grid-starter; tests must use a small synthetic in-memory DuckDB with the same columns. I (Claude Code) will run the real export.

INPUT TABLES (read models/60_mart_utility.sql for exact columns): mart_utility_impact, fct_team_rounds (team_id, map, side, won, game_id, series_id, round_num), dim_teams (team_id, team_name), ref_maps (map, n_series, n_rounds, in_scope), ref_ability_agent (ability, agent, casts), and assets/maps/maps_index.json (committed callout file).

export/insights.py — pure functions, no DB access:
- label(slug) -> display name: 'dark-cover' -> 'Dark Cover', 'poison-cloud' -> 'Poison Cloud'; agent 'kayo' -> 'KAY/O'; others title-case.
- pct(x) -> int percent rounded half-up; pp(x) -> signed string like '+1.4 pp' / '-0.7 pp' (one decimal; x is a probability delta, so 0.014 -> '+1.4 pp').
- CONF = {'solid': '(green dot)', 'maybe': '(yellow dot)', 'too_few': '(red dot)'}.
- usage_insight(cell, team_name) -> dict for one mart row with zone != 'ALL'. Text EXACTLY:
  '{team} {agent} uses {Ability} from {zone} in {rwc}/{rp} {side_word} rounds ({use}%), vs {lg}% for other {agent} players.'
  where side_word = 'attack' for attacker, 'defense' for defender; use = pct(usage_rate); lg = pct(league_usage_rate).
  If league_impact_confidence == 'solid', append: ' League-wide, that cast is worth {pp(league_impact)} of round win probability.'
  Advice sentence (separate field 'advice'): defender cell -> 'Expect {Ability} at {zone} when you hit that area.'; attacker cell -> 'Expect {Ability} from {zone} early; plan to play around it.'
  Return {'text', 'advice', 'confidence': cell['usage_edge_confidence'], 'badge': CONF[...], 'evidence': {'rounds_with_cast': rwc, 'rounds_played': rp, 'casts': casts, 'usage_rate', 'league_usage_rate', 'usage_z', 'league_impact', 'league_impact_ci': [li - 1.96*se, li + 1.96*se], 'league_rounds_with_cast'}, 'map', 'side', 'ability', 'agent', 'zone'}.
- top_insights(cells, team_name, map, n=3): candidates = zone != 'ALL', usage_edge_confidence == 'solid', usage_rate > league_usage_rate, rounds_with_cast >= 8. Score = usage_z * (1.5 if league_impact_confidence == 'solid' else 1.0). Sort by score desc, keep at most one insight per (ability, side), return first n via usage_insight. Deterministic tie-break by (ability, zone).

export/run.py — CLI 'python -m export.run [--db build/qtfy.duckdb] [--out app/data] [--min-team-rounds 100]':
- Teams in scope: total rounds in fct_team_rounds >= min_team_rounds.
- Cells exported: mart rows for in-scope teams with rounds_played >= 8 and rounds_with_cast >= 3, maps where ref_maps.in_scope. Round floats to 4 decimals.
- Write app/data/index.json: {generated_at (UTC ISO), evidence: {series, games, rounds} counted from fct_team_rounds (distinct series_id, distinct game_id, distinct (game_id, round_num)), maps: [{map, n_series, n_rounds}] in-scope only, abilities: {ability: agent}, teams: [{team_id, team_name, rounds, maps: [{map, rounds, attack_rounds, defense_rounds, win_rate}]}] sorted by rounds desc}.
- Write app/data/teams/{team_id}.json: {team_id, team_name, maps: {map: {rounds, sides: {attacker: [cells...], defender: [cells...]}, insights: top_insights(...)}}}. Each cell keeps: ability, agent, zone, rounds_played, rounds_with_cast, casts, usage_rate, usage_shrunk, league_usage_rate, usage_z, league_impact, league_impact_se, league_rounds_with_cast, impact, impact_ci_lo, impact_ci_hi, win_rate_with, win_rate_without, usage_confidence, usage_edge_confidence, league_impact_confidence, impact_confidence.
- Write app/data/league.json: per map -> side -> list of {ability, agent, zone, league_impact, league_impact_se, league_rounds_with_cast, league_usage_rate, league_impact_confidence} (one row per distinct map/side/ability/zone, zone != 'ALL').
- Copy assets/maps/maps_index.json to app/data/maps.json and the minimap PNGs for in-scope maps to app/data/minimaps/{map}.png.
- JSON compact (separators=(',',':')), UTF-8, ensure_ascii=False.
- Print a one-line summary (teams, files, total MB).

tests/test_export.py: label/pct/pp edge cases; usage_insight exact text for one attacker and one defender cell, with and without the league-impact clause; top_insights filtering, one-per-(ability, side) rule and determinism; run on a synthetic DuckDB into tmp_path and assert files exist, a recursive scan of all exported JSON finds no keys named event_id, game_id, round_num, series_id, player_id, occurred_at; team filter respects --min-team-rounds.
Add Makefile target 'export' is already present ($(PY) -m export.run) — leave it. Do not modify other existing files. Do not git commit.
Acceptance: 'source .venv/bin/activate && python -m pytest -q tests' exits 0.
**Log:** `docs/junie-runs/20261129-151507.log`
**Outcome:** Accepted, then fixed by Claude Code. Junie implemented the spec exactly (insight text matched templates verbatim) and added two things unasked: a forbidden-key license guard run before every write, and cleanup of stale team files. Real export: 137 teams but **78 MB**, too heavy for a static app. Claude Code changed team cells to a columnar layout, dropped league fields duplicated per team, raised the min cast-rounds to 5, split `league.json` per map, and updated Junie's tests to match → 18 MB total, ~80 KB per team file.
**Session:** `session-261129-151508-pwc6` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $0.78
**Files changed by Junie:** export/insights.py, export/run.py, tests/test_export.py

## Junie run 20261129-152508
**Task:** Add front-end unit tests to the Vite + React app in app/ (TypeScript). Read app/src/data.ts, app/src/MapBoard.tsx, models/40_zones.sql and export/insights.py first.

Tasks:
1. Add vitest as a devDependency in app/package.json (npm install inside app/), with script "test": "vitest run". Use the default node environment; no DOM testing library needed.
2. NEW file app/src/data.test.ts:
   - zoneLabel matches the SQL in models/40_zones.sql for 'Attacker Side'/'Defender Side'/normal super regions (e.g. {super:'A', region:'Main'} -> 'A Main', {super:'Attacker Side', region:'Spawn'} -> 'Attacker Spawn').
   - toMap applies the valorant-api transform with the axes swap: u = y*xMultiplier + xScalarToAdd, v = x*yMultiplier + yScalarToAdd. Test with simple numbers.
   - label/pct/pp: parity with export/insights.py for these cases: label('dark-cover')='Dark Cover', label('kayo')='KAY/O', pct(0.534)='53%', pp(0.014)='+1.4 pp', pp(-0.0072)='−0.7 pp' (data.ts uses a real minus sign U+2212 in the UI; keep it).
   - loadTeam decodes the columnar {cols, rows} format: stub global fetch with vi.stubGlobal to return a tiny synthetic team JSON; assert cells come back as objects with the right keys and values.
3. NEW file app/src/MapBoard.test.ts: summarise(meta, cells, league) with a synthetic 3-callout map: zone with two cells picks the one with the highest usage_z as top; usage is the max usage_rate in the zone; worth comes from the league row for (top.ability, zone); zones with no cells have top=null; 'ALL' rollup cells are ignored.
4. Root Makefile: change the 'app' target to 'cd app && npm run dev' and add target 'app-test' running 'cd app && npm test'; make the existing 'test' target also run app-test after pytest.
Synthetic data only. Do NOT read anything in ../stl-hackathon-2026-grid-starter or build/. Do not change app/src/*.tsx/*.ts source files except to export a function if a test needs it (say so in your summary). Do not git commit.
Acceptance: 'cd app && npm test' passes and 'cd app && npm run build' still succeeds; 'source .venv/bin/activate && make test' passes.
**Log:** `docs/junie-runs/20261129-152508.log`
**Outcome:** Accepted. Claude Code designed and built the UI (`app/src/*`); Junie added vitest with 13 tests covering cross-language parity (TS zone labels = SQL zone labels, TS `label/pct/pp` = Python insight formatting), the minimap transform, columnar decoding and `summarise`, and wired `make test` to run pytest + vitest. Diff reviewed: no source changes, synthetic data only. Full suite: 30 pytest + 13 vitest pass.
**Session:** `session-261129-152509-bl7r` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $0.38
**Files changed by Junie:** package.json, src/data.test.ts, src/MapBoard.test.ts, ~/proj/qtfy/Makefile

## Junie run 20261129-154822
**Task:** UI polish task in the Vite + React app under app/ (TypeScript). Read app/src/App.tsx, app/src/MapBoard.tsx, app/src/index.css and app/src/MapBoard.test.ts first. Synthetic data only; do NOT read ../stl-hackathon-2026-grid-starter or build/.

1. MAP LABEL COLLISIONS (app/src/MapBoard.tsx). Zone labels overlap each other and hide behind bubbles (e.g. 'A Hut' vs 'A Site', 'C Waterfall' under a bubble). Implement and EXPORT a pure function placeLabels(items: {zone: string; u: number; v: number; r: number; priority: number}[], opts?) => Map<string, {x: number; y: number} | null> working in the SVG's unit square (viewBox 0 0 1 1). Estimate label box width = 0.0105 * zone.length + 0.006, height = 0.026. Process items by priority descending (priority = the circle radius, selected zone gets +1). For each, try candidate positions in order: above, below, right, left of the circle (gap 0.006). Accept the first candidate whose box stays inside [0,1]x[0,1] and does not overlap any already-placed label box or any OTHER circle's bounding square. If none fit, return null (label hidden; the <title> tooltip still names the zone). In MapBoard render text at the placed position (text-anchor middle for above/below, start/end for right/left); always show the label of the selected zone and of a hovered zone even if it would collide (draw it last, on top, with the existing paper-coloured stroke halo).
2. TABLE <-> MAP LINKING. Add optional props to MapBoard: hovered: string | null and onHover: (zone: string | null) => void. Hovering/focusing a bubble calls onHover; a hovered zone gets class 'zone-hover' (thicker ink stroke, label forced visible). In App.tsx add state hoveredZone; hovering/focusing a table row sets it to the row's zone (mouseenter/mouseleave and focus/blur on the <tr>, make rows focusable with tabIndex=0) and clicking a row selects that zone (setZone) without changing filters. Rows whose zone equals hoveredZone or the selected zone get class 'row-linked' (subtle background using var(--board-deep)). Keep keyboard access working (Enter on a focused row selects it).
3. The existing 'Show on map' already scrolls and the selected bubble pulses via CSS (.zone-selected animation). Make sure the pulse restarts when the same zone is selected again from a card (e.g. key the selected <g> on a counter or toggle the class off/on); respect prefers-reduced-motion (no animation).
4. Tests: add to app/src/MapBoard.test.ts unit tests for placeLabels: two items at the same point -> the lower-priority label is moved to another side or hidden, never overlapping; a label that would leave the square is moved; a label overlapping another circle's square is not placed there; deterministic output for the same input order.
Do not change data files, export code, models or Python. Do not git commit.
Acceptance: 'cd app && npm test' and 'cd app && npm run build' both pass.
**Log:** `docs/junie-runs/20261129-154822.log`
**Outcome:** Accepted. Coach-feedback items #16 (label collisions) and #18 (table↔map linking). Junie wrote a pure, exported `placeLabels` (priority order, 4 candidate sides, no overlap with labels or other bubbles, hide if nothing fits) with 7 tests including a 30-item determinism/no-overlap run, plus hover/focus linking, keyboard selection and a pulse that restarts on re-selection. Diff stayed in scope (4 app files). Verified in the browser on Haven: no overlapping labels. Noted trade-off it flagged: re-selecting the same zone re-creates the bubble, so keyboard focus is lost in that case.
**Session:** `session-261129-154823-4kgy` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $0.78
**Files changed by Junie:** app/src/MapBoard.tsx, app/src/index.css, app/src/App.tsx, app/src/MapBoard.test.ts, src/MapBoard.test.ts

## Junie run 20261130-142250
**Task:** Create THREE NEW files in the Vite + React + TypeScript app under app/src, plus tests. Do NOT edit any existing file (another agent is rewriting App.tsx, MapBoard.tsx and index.css right now). Synthetic data only; do not read ../stl-hackathon-2026-grid-starter or build/.

1. app/src/theme.ts
   export type ThemePref = 'system' | 'light' | 'dark';
   export const THEME_KEY = 'qtfy-theme';
   export function readPref(storage?: Storage | null): ThemePref  -> reads THEME_KEY, returns 'system' for missing/invalid; wrap every storage access in try/catch (storage may throw or be null).
   export function applyPref(pref: ThemePref, root: HTMLElement = document.documentElement): void -> 'system' removes the data-theme attribute; 'light'/'dark' set root.dataset.theme. (CSS handles system via prefers-color-scheme when the attribute is absent.)
   export function useTheme(): [ThemePref, (p: ThemePref) => void] -> React hook: initial state readPref(localStorage-safely), applies on change, persists with try/catch.
2. app/src/ThemeToggle.tsx
   export function ThemeToggle({ pref, onChange }: { pref: ThemePref; onChange: (p: ThemePref) => void })
   A compact segmented control: role='radiogroup' aria-label='Appearance', three <button role='radio' aria-checked> with inline stroke SVG icons (16px, stroke='currentColor', strokeWidth 1.8, aria-hidden) and aria-label: 'Match system' (half-filled circle / monitor icon), 'Light' (sun), 'Dark' (moon). Root className 'theme-toggle', selected button className 'on'. No styling beyond classNames (CSS is written elsewhere). Arrow keys Left/Right move selection (roving tabindex: selected button tabIndex 0, others -1).
3. app/src/Calibration.tsx
   export interface CalBin { mean_pred: number | null; mean_obs: number | null; n: number }
   export function calibrationPoints(bins: CalBin[], size = 190, pad = 20): { cx: number; cy: number; n: number }[] -> skips bins with null means or n === 0; cx = pad + size*mean_pred, cy = pad - 10 + size*(1 - mean_obs) (so the plot spans x 20..210, y 10..200 for the defaults).
   export function maxGap(bins: CalBin[]): number -> largest |mean_pred - mean_obs| over non-empty bins.
   export function CalibrationChart({ bins }: { bins: CalBin[] }) -> <svg viewBox='0 0 220 220' role='img' aria-label={'Calibration: predicted versus actual round win rate in N bins; largest gap X points'}> with: <rect x=20 y=10 width=190 height=190 fill='none' className='cal-frame'/>, a dashed diagonal <line x1=20 y1=200 x2=210 y2=10 className='cal-diag'/>, one <circle r=5 className='cal-dot'> per point, and axis labels <text className='cal-axis'>PREDICTED</text> (centre bottom, y=216) and ACTUAL (rotated -90 at x=12, y=105). Colours come from CSS classes only.
4. Tests (vitest, node environment, no DOM library): app/src/theme.test.ts (readPref with a fake Storage: valid values, invalid -> 'system', getItem throwing -> 'system', null storage -> 'system'; applyPref against a minimal fake element object exposing dataset and removeAttribute) and app/src/Calibration.test.ts (calibrationPoints mapping for (0,0)->(20,200), (1,1)->(210,10), (0.5,0.5)->(115,105); skips null/empty bins; maxGap).
Do not git commit. Acceptance: 'cd app && npm test' passes (new tests included) and 'cd app && npx tsc -b' succeeds.
**Log:** `docs/junie-runs/20261130-142250.log`
**Outcome:** Accepted. First *parallel* handoff: Claude Code rewrote `App.tsx`, `MapBoard.tsx` and `index.css` for the redesign while Junie built three new files against agreed interfaces: `theme.ts` (System/Light/Dark preference, safe storage), `ThemeToggle.tsx` (radiogroup with roving tabindex) and `Calibration.tsx` (pure point mapping + chart), with 10 new tests. Junie stayed inside its file boundary (verified with `git status`: only new files). Integrated with no changes to its code; 34 front-end tests pass.
**Session:** `session-261130-142251-1g1t` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $0.40
**Files changed by Junie:** src/theme.ts, src/ThemeToggle.tsx, src/Calibration.tsx, src/theme.test.ts, src/Calibration.test.ts

## Junie run 20261225-005748
**Task:** Test and review two analysis scripts. Files: analysis/coach_backtest.py, analysis/habit_backtest.py. Read models/60_mart_utility.sql and export/insights.py for the shipped rule that habit_backtest must mirror.

LICENSE RULE: never read the GRID data, ../stl-hackathon-2026-grid-starter, anything in build/, or the local DuckDB. Do not run the two scripts' main() against the real DB. Use synthetic data in an in-memory DuckDB only. Use .venv/bin/python.

1. Refactor habit_backtest.py minimally: move the SQL that builds the temp tables for one split into a function `build(con, order: str) -> None` that main() calls. No change to SQL logic or printed output.
2. Create tests/test_backtests.py covering:
   - slope(): exact weighted slope on a known line; about 0 on unrelated data.
   - cells(): on a small synthetic metric + `split` table, train/test gaps equal hand-computed values, the league mean excludes the team itself, and cells below MIN_TRAIN/MIN_TEST are dropped.
   - build(): a planted habit that persists is labelled 'solid' and keeps its rate on test; a habit present only in train shows rate2 = 0 (missing test casts count as zero, not dropped); test rows never influence the train rate or league rate; the 'solid'/'maybe' thresholds (n >= 20, z >= 2.5 / 1.5, k >= 8) match the shipped rule.
3. Review both scripts for bugs (train/test leakage, wrong denominators, join fan-out, NULL handling, nondeterminism). Do NOT fix logic; list findings in your final answer with file:line and severity, or say none.

Only touch analysis/habit_backtest.py and tests/test_backtests.py. Acceptance: .venv/bin/python -m pytest -q passes. Do not commit.
**Log:** `docs/junie-runs/20261225-005748.log`
**Outcome:** Accepted. Refactor kept the SQL unchanged; 12 synthetic-data tests with hand-computed values. Its review found real bugs in Claude Code's backtests: the league rate did not match the shipped mart, NULL outcomes counted as zero, and test rows leaked into the pooled rows. It missed nondeterministic tie-breaking (three metrics moved between identical runs). Fixes sent back as a follow-up in the same session.

## Junie run 20261225-010043
**Mode:** task
**Task:** continue abc
**Log:** `docs/junie-runs/20261225-010043.log`
**Outcome:** No work done. Accidental run: Claude Code was testing the wrapper's argument checks and a shell-quoting slip sent "continue abc" as a real task. Junie asked for clarification and changed nothing.
**Session:** `session-261225-010043-gu1f` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $0.18
**Files changed by Junie:** none
**Session:** `session-261225-005749-1dgd` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $0.87
**Files changed by Junie:** analysis/habit_backtest.py, tests/test_backtests.py

## Junie run 20261225-010224
**Mode:** continue
**Task:** Fix the findings from your review. You may touch analysis/habit_backtest.py, analysis/coach_backtest.py, analysis/coach_spike.py (only the `snaps` table), tests/test_backtests.py. AGENTS.md rules apply; synthetic data only.

habit_backtest.build():
1. Add column `league_ship` to `claims` (and so `res`): the shipped league rate computed on the same split half, i.e. sum(k)/sum(n) over ONLY teams with at least one cast in that map/side/agent/ability/zone (as cell/lusage do in models/60_mart_utility.sql). Use league_ship for z and for the "rate > league" filter, exactly as the app does. Keep `league`/`league2` as they are (all teams that fielded the agent) because they are used to measure the gap consistently on both halves.
2. Add the shipped guard k <= n. Add agent to the test-side joins to `used` and `lg`.

coach_backtest:
3. cells(): ignore rows where y IS NULL.
4. pooled(): centre y per map AND per train/test half (join `split`), so no test rows affect train gaps. Its output columns must stay game_id, team, map, sub, y.
5. CONTROL: choose combos from train rows only (join `split` on team and game_id; train), and put a '|' separator between side, ability and zone.
6. slope(): return nan when weighted x has no variance; bootstrap CI uses np.nanpercentile.
7. Determinism: A4 fake must break ties in arg_max(site, n) deterministically (by site name). In coach_spike.BASE `snaps` must hold one event_id per (game_id, round_num, occurred_at), chosen deterministically (max(event_id)).

Tests: update the existing ones to the new league_ship rule by adding non-persisting background casters where needed (a zone only one team uses can no longer be a claim), and add one test each for: league_ship excluding teams with zero casts, NULL y ignored, pooled() train gaps unaffected by test rows, slope nan on constant x.
Acceptance: .venv/bin/python -m pytest -q passes.
**Log:** `docs/junie-runs/20261225-010224.log`
**Outcome:** Accepted. Claude Code reviewed the diff, reran the 55 Python tests and both backtests, and corrected the numbers in METHODOLOGY.md. The conclusion held: habits are real but overstated.
**Session:** `session-261225-005749-1dgd` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $1.52
**Files changed by Junie:** analysis/coach_spike.py, analysis/coach_backtest.py, analysis/habit_backtest.py, tests/test_backtests.py

## Junie run 20261225-013103
**Mode:** task
**Task:** Do Task 1 (Scout board) in docs/FRONTEND_PLAN.md, and only Task 1. Read that spec fully, then app/mock/board.html (the approved design), app/src/App.tsx and app/src/data.ts. Touch only the files the task lists. Meet every acceptance check in the spec and report the command results.
**Log:** `docs/junie-runs/20261225-013103.log`
**Outcome:** Accepted. Faithful React port of the approved board; no metric logic duplicated, confidence labels and all filters kept. Re-run by Claude Code: 57 app tests, type check, lint (warnings only) and build pass. Junie had no browser, so Claude Code checked it in one.
**Session:** `session-261225-013105-1b93` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $2.17
**Files changed by Junie:** src/board/model.ts, src/board/agents.ts, src/board/AgentFace.tsx, src/board/MapTile.tsx, src/board/KnowFirst.tsx, src/board/HabitDetail.tsx, src/board/AreaSplit.tsx, src/board/LeagueCompare.tsx, src/board/Timing.tsx, src/board/Board.tsx, src/board/Method.tsx, src/board/board.css, src/App.tsx, app/src/board/model.test.ts, app/src/board/agents.test.ts

## Junie run 20261225-015544
**Mode:** task
**Task:** Build Task A (Sealed Brief view) exactly as specified in docs/FRONTEND_PLAN.md under 'Revised plan'. Create app/src/brief/Brief.tsx, brief.css, model.ts and model.test.ts, and wire the new view into app/src/App.tsx (nav label 'Sealed brief', hash #view=brief&match=<id>). Do not change app/src/data.ts: its types and loaders (loadBriefs, loadScorecard, Brief, BriefCall, Scorecard) are the contract. Never open build/ or real data files; use small synthetic fixtures in tests. Reuse AgentFace, agents.ts, CONF_TEXT and the .qb tile styles, fonts and colour variables from app/src/board/board.css so it looks like the same product; no new dependencies. Keep pure logic (grouping calls, tally, 'about X in 10' wording, match label, per-label right share, track positions) in brief/model.ts with unit tests, including: results are absent before reveal, tally counts, not_tested wording names the agent, and the null-briefs state. Results must not be in the DOM before Reveal. Acceptance: in app/, npm test, npx tsc -b --noEmit, npm run lint and npm run build pass; no horizontal scroll at 375 px; keyboard focus visible; prefers-reduced-motion respected; outcomes never by colour alone.
**Log:** `docs/junie-runs/20261225-015544.log`
**Outcome:** Accepted with changes. The logic was right and results are truly absent before Reveal. Claude Code then redid the layout (Reveal at the top, one row per call, bar visible from the start) after seeing it in a browser, and fixed "they didn't play X" for agents played only a few rounds.
**Session:** `session-261225-015550-19cg` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $1.42
**Files changed by Junie:** app/src/brief/model.ts, app/src/brief/Brief.tsx, app/src/brief/brief.css, app/src/App.tsx, src/brief/model.test.ts

## Junie run 20261225-020425
**Mode:** task
**Task:** Build the match-plan tiles from Task B in docs/FRONTEND_PLAN.md ('Revised plan'), tiles only: TrapMap, Lineup and WatchThese in app/src/board/, replacing the AreaSplit and Timing tiles on the board (delete AreaSplit.tsx and Timing.tsx and the model code and tests only they use). Also never show habits with agent_recent === false on the board. Do NOT restyle Method, do the print stylesheet or delete MapBoard/ThemeToggle: that is a separate task. Types and loaders are ready in app/src/data.ts (TeamMap.form, .traps, .plants, loadWatch, Watch): do not change data.ts. Never open build/ or real data files; test with small synthetic fixtures. Details: (1) TrapMap 'Where their traps go': one row per site with the trap rate as a bar, league_rate as a black reference line, and 'N of M defense rounds, last 5 games' using the real counts. When who === 'them', load our own team's file (team named Cloud9 for VCT opponents, Cloud9 GC for Game Changers) and show our plants per site from its plants on the same map as 'We planted here 9 times'. Mark the site with the lowest rate as 'Lightest'. Under it one sentence: if that site also has the lowest league_rate, 'Every team leaves A lighter on this map.', otherwise '<Team> leaves A lighter than other teams do.' Footnote: 'Going away from the trapped site won slightly more often. A lean, not proof.' (2) Lineup 'Who they play now': agent faces for form.lineup, 'Same five for N games' (singular for 1: 'New line-up last game'), 'Last played Aug 2025', dropped agents greyed with the text 'Not seen in the last 3 games: Astra, Breach. Ignore older notes about them.', and a visible note 'Old data: check recent VODs' when last_played is more than 6 months before the index generated_at. Self-scout uses 'you' wording. (3) WatchThese 'Rounds to watch' only when loadWatch() has data for the team, map and side: the habit name, then two groups 'It worked' (won) and 'It got beaten' (lost), each round as 'vs Example Team, 3 Mar 2025, round 9 at 4-4' with '0:30 into the round, about 20:15 into the map' and '1v1, then 1v0' from alive. Put wording and selection logic in board/plan.ts with unit tests. Match the existing board.css tiles, fonts and colours; no new dependencies; sentence case, no uppercase labels. Tiles must fill the grid without empty gaps on desktop when WatchThese is present or absent. Acceptance: in app/, npm test, npx tsc -b --noEmit, npm run lint and npm run build pass; no horizontal scroll at 375 px; nothing conveyed by colour alone.
**Log:** `docs/junie-runs/20261225-020425.log`
**Outcome:** Accepted with changes. Matches the spec and is well tested. Junie reported that rounds to watch covered only 12 teams; Claude Code fixed that in `export/local.py`, replaced "last 5 games" with the real count, and fixed the board layout below 1,320 px after checking it in a browser.
**Session:** `session-261225-020431-mj28` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $1.88
**Files changed by Junie:** app/src/board/plan.ts, app/src/board/TrapMap.tsx, app/src/board/Lineup.tsx, app/src/board/WatchThese.tsx, app/src/board/Board.tsx, app/src/App.tsx, app/src/board/model.ts, app/src/board/model.test.ts, app/src/board/board.css, app/src/board/plan.test.ts

## Junie run 20261225-021648
**Mode:** review
**Task:** Review the uncommitted changes on branch match-plan for real bugs only, most serious first, with file:line and a concrete failing case. Focus on: models/60_mart_utility.sql, models/70_forecast.sql and models/80_match_plan.sql (leakage of later games into forecasts, NULL handling, double counting, joins that drop or duplicate rows), models/40_zones.sql, export/insights.py, export/run.py, export/local.py, analysis/key_moments.py, app/src/brief, app/src/board, app/src/data.ts and app/vite.config.ts. Check licence safety: per-match or per-round data must never reach app/public/data or app/dist, and results must not be in the DOM before Reveal. Check accessibility and wording that claims more than docs/METHODOLOGY.md supports. Do not open build/ or any real data file; do not change any file.
**Log:** `docs/junie-runs/20261225-021648.log`
**Outcome:** Accepted; Claude Code fixed all four findings. (1) The public line-up came from one game with its month: now the last 3 games, season only, 2-game minimum. (2) Calibration bins included habits a team had not shown yet: now only habits seen in earlier games. (3) Possible `KeyError` when a map had plants but no line-up: skipped, with a test. (4) The brief's "earlier games" count was per agent: now per map.
**Session:** `session-261225-021653-onhy` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $1.17
**Files changed by Junie:** none

## Junie run 20261225-042259
**Mode:** task
**Task:** Build one UI tile in app/: the rounds behind the selected habit. Logic is DONE in app/src/board/rounds.ts (drill, whenText, BANDS) and app/src/data.ts (loadRounds, HabitRounds): read them, do not change them, do not duplicate any logic or number formatting. Never read build/ or app/public/data; test with synthetic fixtures only.
Files you may touch: NEW app/src/board/RoundsTile.tsx, app/src/board/HabitDetail.tsx, app/src/board/Board.tsx, app/src/board/plan.ts (boardLayout only), app/src/board/plan.test.ts, app/src/board/tiles.test.tsx, app/src/App.tsx, app/src/board/board.css.
1) RoundsTile({ d: Drill, title: string, className }): section.qb-t.qb-rounds id="qb-rounds" tabIndex -1, h2 "Every round they did it" (who self: "Every round you did it", so also take who), under it p.qb-habit with title (e.g. "Vyse Razorvine from C Bend") and a line "53 of 137 rounds. Won 30 of those 53."
2) A row of band buttons (only bands with n > 0), each showing band text and count and a small proportional bar; click toggles a filter to that band, aria-pressed; click again clears.
3) A list of games, newest first: heading "vs OPPONENT, 3 Aug 2025, won 13-5" (use dateLabel from ../brief/model; won/lost/drew from score), the count "10 of 12 rounds", then one button chip per used round: "Round 4" strong, the clock under it ("1:12", "Setup", "After plant") and a drawn win/loss mark with the word Won or Lost for screen readers (never colour alone, no emoji). A game with no use shows "Not used" text instead of chips. With a band filter on, show only matching chips and hide games with none.
4) Clicking a chip shows its r.detail sentence right under that game chips (aria-live polite); one open at a time; click again closes. State resets when the habit changes (use a key in Board).
5) Show 4 games at first, then a button "Show all N games" / "Show fewer". 
6) HabitDetail: add whenText(c) as a line after the rounds sentence, and, when a new optional prop onRounds is given, a button "See the rounds" that calls it. Board passes onRounds only when drill() is not null; it scrolls #qb-rounds into view (respect prefers-reduced-motion) and focuses it.
7) App loads loadRounds(teamId) with useAsync like team data, and passes it only when it belongs to the current team (avoid showing the previous team data while loading: carry the team id with the result as the league loader does). Board computes drill with useMemo.
8) boardLayout: new tile "rounds", span 12, directly after the compare/lineup row and before watch. Update plan tests.
9) CSS: reuse existing qb- tokens and look (soft tiles, Sofia Sans, rounded chips), chips wrap, 44px min touch height, works at 375px wide with no sideways scroll, hidden in print. Plain sentence-case words, no middle dots, no em dashes, no all caps.
Acceptance: from app/: npx vitest run, npx tsc -b --noEmit, npm run lint (no new errors), npm run build all pass, with new tests in tiles.test.tsx for the tile (counts, chips, not-used game) using synthetic data.
**Log:** `docs/junie-runs/20261225-042259.log`
**Outcome:** Accepted with small changes. The tile matches the spec and reuses the logic Claude Code wrote in `rounds.ts`. Claude Code changed the first view to 3 games (4 left a hole in the three-column layout), added a line explaining the times, and checked it in a browser at desktop and phone width.
**Session:** `session-261225-042300-1t9n` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $1.00
**Files changed by Junie:** board/RoundsTile.tsx, board/plan.ts, board/HabitDetail.tsx, App.tsx, board/Board.tsx, board/board.css, board/plan.test.ts, board/tiles.test.tsx

## Junie run 20261225-053355
**Mode:** task
**Task:** Build two UI tiles in app/: "Plays they run together" (combos) and "How they stack sites" (stacks). ALL logic and wording is DONE in app/src/board/plays.ts, with types Combo, Stacks, StackTell in app/src/data.ts: read them, do not change them, do not duplicate logic or number formatting. Never read build/ or app/public/data; test with synthetic fixtures only.
Files you may touch: NEW app/src/board/Combos.tsx, NEW app/src/board/StackTile.tsx, app/src/board/Board.tsx, app/src/board/plan.ts (Tile type and boardLayout only), app/src/board/plan.test.ts, app/src/board/tiles.test.tsx, app/src/board/board.css.
1) StackTile({ stacks, who, className }): section.qb-t.qb-stacks, h2 "How they stack sites" (who self: "How you stack sites"), line "Defense rounds with 3 or more defenders on a site. The black line is other teams.", then one row per stackRows() site that looks exactly like a TrapMap row (reuse the qb-traprows, qb-trapbar, qb-site, qb-trapnum classes, rate and league_rate), stackCount() as the small text and a "Most" mark on the row with most. Then h3 "Skills that give it away" with one item per tell: AgentFace with the ability badge, tellTitle strong, tellText, tellRead. No tells: noTells(who). Footnote p.qb-fn STACK_NOTE.
2) Combos({ combos, who, book, className }): section.qb-t.qb-combos, h2 "Plays they run together" (self: "Plays you run together"), then one card (li) per combo: comboWhen as the card heading, the parts left to right as AgentFace with ability badge plus agent and ability name, the zone, and delayText under each, joined by a drawn line, wrapping to a vertical list on narrow screens; then comboCount and comboRead. Footnote COMBO_NOTE. StackTile also takes book.
3) boardLayout: new tiles "stacks" and "combos" directly after the compare/lineup row and before "rounds". Both present: stacks span 4 and combos span 8 in one row; only one present: span 12. Rows must always add up to 12. Update the plan tests, including the every-mix test.
4) Board: stacks tile only when side is "defender" and tm.stacks has sites; combos tile only when rounds?.[meta.slug]?.[side].combos has items (local data, already a prop).
5) CSS: reuse the qb- tokens and look of the existing tiles (soft inner tiles, rounded, Sofia Sans); at span 12 the stack rows and tells sit side by side, at span 4 they stack; combos cards in a grid of 2 columns when wide, 1 when narrow; no sideways scroll at 375px; print: hide combos (single-column prints stay one page) and hide stacks. Plain sentence case, no emoji, no middle dots, no em dashes, no all caps, never colour alone.
Acceptance: from app/: npx vitest run, npx tsc -b --noEmit, npm run lint (no new errors), npm run build all pass, with new tests in tiles.test.tsx for both tiles using synthetic data.
**Log:** `docs/junie-runs/20261225-053355.log`
**Outcome:** Accepted with changes. The tiles match the spec and reuse the logic in `plays.ts`. After checking in a browser, Claude Code gave both tiles the full width (side by side left a large gap), showed the advice once per site instead of under every skill, and changed "expect" to "watch for", because some combos happen in only 15% of rounds.
**Session:** `session-261225-053356-fpmy` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $1.03
**Files changed by Junie:** board/StackTile.tsx, board/Combos.tsx, board/plan.ts, board/Board.tsx, board/plan.test.ts, src/board/tiles.test.tsx, board/board.css

## Junie run 20261225-060828
**Mode:** task
**Task:** Build one UI tile in app/: "Their usual scans". ALL logic and wording is DONE in app/src/board/scans.ts, with type Scan and TeamMap.scans in app/src/data.ts: read them, do not change them, do not duplicate logic. Never read build/ or app/public/data; test with synthetic fixtures only.
Files you may touch: NEW app/src/board/ScanTile.tsx, app/src/board/Board.tsx, app/src/board/plan.ts (Tile type and boardLayout only), app/src/board/plan.test.ts, app/src/board/tiles.test.tsx, app/src/board/board.css.
1) ScanTile({ scans, meta, pos, who, book, className }): section.qb-t.qb-scans, h2 "Their usual scans" (self: "Your usual scans"), p scanLead(who). Body in two columns: LEFT a square mini map, drawn like MapTile does its base (reuse .qb-map with its --m variable and .qb-metal; do not reuse the habit markers), with an svg overlay viewBox "0 0 100 100" drawing scanArrow() for each scan as a line with an arrow head (marker or polygon) in var(--qb-ink) with a white outline so it reads on the map, and a small round number badge (1, 2, 3...) at the start of each arrow. If two scans start at the same zone, offset the badges so both numbers are readable. RIGHT an ordered list with the same numbers: number badge, AgentFace with the ability badge, scanTitle strong, scanCount, scanAim, scanWhen when not null. The svg is role img with an aria-label naming how many scans are shown. Footnote p.qb-fn SCAN_NOTE.
2) boardLayout: new tile "scans", span 12, directly after the compare/lineup row and before "stacks". Rows must always add up to 12. Update plan tests including the every-mix test.
3) Board: show it when tm.scans?.[side] has items, after applying the agent and ability filters that Board already gets as props.
4) CSS: reuse the qb- tokens and look; the mini map about 380px wide on desktop, full width on phones with the list below; no sideways scroll at 375px; hidden in print like the stacks tile. Plain sentence case, no emoji, no middle dots, no em dashes, no all caps.
Acceptance: from app/: npx vitest run, npx tsc -b --noEmit, npm run lint (no new errors), npm run build all pass, with new tests in tiles.test.tsx using synthetic data.
**Log:** `docs/junie-runs/20261225-060828.log`
**Outcome:** Accepted with small changes. The tile matches the spec and reuses `scans.ts`. After checking in a browser, Claude Code added the site letters to the small map, put the list in two columns on wide screens, and left out directions a team takes in under 60% of its scans.
**Session:** `session-261225-060829-f8wv` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $1.05
**Files changed by Junie:** app/src/board/ScanTile.tsx, app/src/board/plan.ts, app/src/board/Board.tsx, app/src/board/board.css, app/src/board/plan.test.ts, app/src/board/tiles.test.tsx

## Junie run 20261225-070724
**Mode:** task
**Task:** Wording cleanup of user-visible text in app/src only (plus the tests that assert that text). No logic, layout, class name, prop, variable or data changes.
1) American spelling in text a user can read: "licence" becomes "license", "Colour" becomes "Color", "aiming towards" becomes "aiming toward", "defence" becomes "defense". Look for any other British spelling in visible text, aria-labels and titles, and fix it the same way. Leave code comments, file names and identifiers alone.
2) Same term everywhere for the comparison group: visible text that says "the league" or "League-wide" when it means other teams should say "other teams" or "Across all teams", whichever reads correctly. Example: in LeagueCompare "The black line is the league." becomes "The black line is other teams.", as the trap tile already says. Keep the meaning of every sentence exactly the same.
3) Do not touch the strings in worth()/worthShort() logic in app/src/data.ts beyond rule 2, and do not touch export/, models/, docs/ or public/.
Acceptance: cd app && npx vitest run, npx tsc -b --noEmit and npm run lint pass. In the final answer list every string changed as old -> new.
**Log:** `docs/junie-runs/20261225-070724.log`
**Outcome:** Accepted as is. Only visible text changed, and the list of old and new strings matched the diff.
**Session:** `session-261225-070726-te6c` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $0.69
**Files changed by Junie:** data.ts, board/Method.tsx, board/LeagueCompare.tsx, board/KnowFirst.tsx, board/scans.ts, board/scans.test.ts, example/example.ts

## Junie run 20261225-074359
**Mode:** review
**Task:** Final pre-submission review of everything added since commit 77c06ff (use: git diff 77c06ff..HEAD -- models export analysis app/src scripts tests). Report real bugs only, most serious first, each with file:line and a concrete failing case. Focus on: models/85_what_next.sql, 86_scan_aim.sql, 87_combos.sql, 88_stacks.sql (double counting, wrong side, NULLs, joins that duplicate or drop rows, later games leaking into anything called a forecast), export/run.py (display_names, is_full, headlines, the forbidden-key guard), export/insights.py advice for each side and viewer, export/local_rounds.py, app/src/board/{rounds,plays,scans,plan}.ts, app/src/App.tsx view selection (openOn, hash links, switching between Scout and Self-scout), and app/src/example (made-up data must never appear when real local data exists, and must always be labelled). Also say whether any text shown to a coach claims more than the SQL behind it supports. Do not read build/, *.duckdb or the GRID data. Skip style.
**Log:** `docs/junie-runs/20261225-074359.log`
**Outcome:** 7 findings, each checked against the code and the real data. 6 were real and are fixed: made-up tiles could sit next to real round data; Self-scout examples spoke about an opponent; the "other teams" line for stacks included the team itself (at most 1 point off; the trap map had the same mistake, up to 3 points, which Junie did not list); "likely stacked" was said for 18 of 147 signals under 50%; three-skill combos timed the third skill unclearly; opening Method from Self-scout lost the team. 1 cannot happen: the agent was fielded in all 1,095,335 habit rounds. Junie also questioned the scan note: with its stricter filter the result is 79% against 67%, and we say 78% against 67%, so it stays.
**Session:** `session-261225-074400-vtr7` · **Models:** claude-haiku-4-5-20251001, claude-haiku-5-5, claude-opus-5-5, gpt-6-luna · **Cost:** $2.46
**Files changed by Junie:** none
