# Front-end plan (Junie builds, Claude Code specs and reviews)

Approved design: `app/mock/board.html` (tile board, seen at `/mock/board.html` in dev). One Junie run per task, reviewed before the next.

| # | Task | Depends on |
|---|---|---|
| 1 | Port the board into React as the Scout view, with confidence labels and all existing filters | nothing |
| 2 | Self-scout and Method views in the same style; remove dead components and CSS | 1 |
| 3 | The coach feature chosen from `docs/COACH_RESEARCH.md` (spec written after the research) | 1, new export |
| 4 | Player and patch filters | new export |
| 5 | Independent review: accessibility, phone layout, bundle, dead code | 1 to 4 |

## Task 1: Scout board

Files: new `app/src/board/*.ts(x)`, `app/src/board/board.css`, `app/src/App.tsx`, `app/src/main.tsx`, `app/src/index.css`, `app/index.html` (fonts, title). Do not change `data.ts`, `app/mock/`, or anything outside `app/`.

- Read `app/mock/board.html` for layout, colours, type, spacing and behaviour. Rebuild it as typed React components, no `innerHTML`, no new dependencies.
- Components: `MapTile`, `KnowFirst`, `HabitDetail`, `AreaSplit`, `LeagueCompare`, `Timing`, `AgentFace`. Put pure logic in `board/model.ts` (building the item list, marker collision layout, area split, time bins) and unit-test it.
- One selected habit drives every tile. Clicking it on the map, in the list or in either chart selects it.
- Every number comes from `data.ts` loaders and helpers. Effect wording and colours use `worth()`. Never recompute a metric.
- Confidence is required and missing from the mockup: show `CONF_BADGE` + `CONF_TEXT` on each "Know these first" row and in the habit detail, using the insight's own `confidence`, or `claimConfidence()` for other habits. Show the sample size too.
- Keep from the current `App.tsx`: circuit and region filters, opponent list without our own teams, featured landing view, URL hash state, agent and ability filters, loading, error and empty states.
- Scout and Self-scout both use the board, viewer-side colours included (`who`): what helps an opponent is orange, what helps the viewer is green. Method keeps today's calibration content on its own view for now.
- Agent and ability icons come from `https://valorant-api.com/v1/agents?isPlayableCharacter=true` at runtime, in one `board/agents.ts` module so it can be swapped for cached files. If the request fails the board must still work, with agent initials instead.
- Sparse views (3 habits or fewer) must not leave giant empty bars: cap bar width.
- Light theme only for now; remove the theme toggle from the header but leave its files.

Accept when: `npm test`, `npx tsc -b --noEmit`, `npm run lint` and `npm run build` pass in `app/`; no horizontal scroll at 375 px; every control works by keyboard with a visible focus ring; `prefers-reduced-motion` is respected.

## Revised plan (2026-12-25, after the coach review)

Tasks 2 to 4 above are replaced by these. Data layer and types are already in `app/src/data.ts`; do not change it.

### Task A: Sealed Brief view
New view `brief`, first in the nav after Scout, label "Sealed brief". New files in `app/src/brief/`: `Brief.tsx`, `brief.css`, `model.ts`, `model.test.ts`; wire it in `App.tsx`.

The idea: pick a past Cloud9 match, read the brief QTFY would have written the night before using only earlier games, press **Reveal**, and each call turns right or wrong.

- Data: `loadBriefs()` (null when the per-match file is not available) and `loadScorecard()`.
- Match picker: list or select of briefs, newest first, default the newest. Never default to the best one. Show "Cloud9 vs G2 Esports, Haven, 18 Aug 2025". In the hash: `#view=brief&match=<id>`.
- Sealed state: heading "What we'd have told you before this match", line "Written from N earlier games on this map. Nothing from this match." Calls grouped by "When they attack" / "When they defend". Each call: agent face, `text`, badge + `CONF_TEXT`, "Expect about X in 10 rounds. Other teams: Y in 10." and the sample "31 of 37 earlier rounds". The final score and all results are hidden, and not present in the DOM, until Reveal.
- Reveal: one button. Calls flip in order, 120 ms apart (instantly with `prefers-reduced-motion`). Each shows a track with three marks: other teams, our call, what happened; plus "Happened in 9 of 12 rounds" and an outcome in words and an icon, never colour alone: "Right" / "Wrong" / "Not tested: they didn't play Breach". Then the match score and a tally "6 right, 2 wrong, 1 not tested" announced with `aria-live`. "Seal it again" resets; changing match also seals it.
- One line explains the rule: "Right means the match landed closer to our number than to what other teams do."
- Scorecard tile, always visible: from `loadScorecard()`: "Across 1,993 past briefs" with right share of tested calls per label (solid, maybe) and the count, and a small chart of `bins` (said vs happened, diagonal reference).
- When `loadBriefs()` gives null: show the scorecard and one line "Single-match results stay on the analyst's machine because of the data licence." No error styling.

### Task B: Match plan on the Scout board, and clean-up
- Replace `AreaSplit` and `Timing` with two tiles, only when the data exists:
  - `TrapMap` ("Where their traps go"): per site A/B/C from `tm.traps`: `rate` as a bar, `league_rate` as the reference line, "42 of 54 rounds". When scouting, also our team's plants per site from the matching own team (Cloud9 for VCT, Cloud9 GC for Game Changers) on the same map. Mark the least-trapped site. Say "Every team leaves this side lighter" when the lowest `league_rate` is the same site, otherwise "Lighter than other teams leave it". Footnote: "Going away from the trapped site won slightly more often. A lean, not proof." Show on both sides: it describes their defence.
  - `Lineup` ("Who they play now"): faces of `form.lineup`, "Same five for N games", last played month, and `dropped` agents greyed out with "Not seen in the last 3 games: ignore older notes about them". Warn when `last_played` is more than 6 months before the newest `last_played` in view of the index date.
- `WatchThese` tile from `loadWatch()` when not null: up to 6 rounds in two groups, "It worked" (`won`) and "It got beaten", each "vs Example Team, 3 Mar 2025, round 9 (4-4), 0:30 into the round, about 20:15 into the map".
- Never show habits with `agent_recent === false` on the map.
- Restyle `Method` in the board style, using `loadScorecard()` for a said-vs-happened chart; drop the hard-coded "1 in 10".
- Print stylesheet: the Scout board prints as one clean page (no nav or filters).
- Delete `MapBoard.*`, `ThemeToggle.tsx`, `theme.*` and their CSS if unused.

### Task C: Independent review
Accessibility, phone layout, bundle, dead code, licence (no per-match data in `dist/`).
