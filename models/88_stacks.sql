-- Stacks: how many living defenders are around each site 10 seconds after barriers drop.
-- 10 s is late enough that everyone has taken their spot and early enough that few have rotated.
-- Positions come from the last snapshot before that moment; rounds where it is over 5 s old are left out.
-- A stack is 3 or more defenders around one site (its whole area: site, main, link and so on).
CREATE OR REPLACE MACRO stack_at_s() AS 10;
CREATE OR REPLACE MACRO stack_size() AS 3;

CREATE OR REPLACE TABLE fct_defense_setup AS
WITH snaps AS (
    SELECT game_id, round_num, occurred_at AS snap_at, max(event_id) AS event_id FROM raw_positions GROUP BY ALL
), cp AS (
    SELECT game_id, round_num, map, live_at + to_seconds(stack_at_s()) AS cp_at FROM dim_rounds WHERE live_at IS NOT NULL
), s AS (
    SELECT cp.game_id, cp.round_num, cp.map, snaps.event_id
    FROM cp ASOF JOIN snaps ON snaps.game_id = cp.game_id AND snaps.round_num = cp.round_num AND snaps.snap_at <= cp.cp_at
    WHERE date_diff('millisecond', snaps.snap_at, cp.cp_at) <= 5000
), who AS (
    SELECT s.game_id, s.round_num, s.map, p.team_id, p.player_id,
           arg_min(k.super_region, (p.x - k.x) ^ 2 + (p.y - k.y) ^ 2) AS area
    FROM s
    JOIN raw_positions p ON p.event_id = s.event_id AND p.alive AND p.x IS NOT NULL
    JOIN fct_team_rounds t ON t.game_id = s.game_id AND t.round_num = s.round_num AND t.team_id = p.team_id AND t.side = 'defender'
    JOIN dim_callouts k ON k.map = s.map
    GROUP BY ALL
)
SELECT team_id, game_id, round_num, map, count(*) AS defenders,
       count(*) FILTER (WHERE area = 'A') AS n_a, count(*) FILTER (WHERE area = 'B') AS n_b,
       count(*) FILTER (WHERE area = 'C') AS n_c, count(*) FILTER (WHERE area NOT IN ('A', 'B', 'C')) AS n_other,
       CASE WHEN count(*) FILTER (WHERE area = 'A') >= stack_size() THEN 'A'
            WHEN count(*) FILTER (WHERE area = 'B') >= stack_size() THEN 'B'
            WHEN count(*) FILTER (WHERE area = 'C') >= stack_size() THEN 'C' ELSE 'none' END AS stack
FROM who GROUP BY ALL HAVING count(*) = 5;

-- Sites per map, and each team's stack rate per site.
CREATE OR REPLACE TABLE mart_stacks AS
WITH sites AS (SELECT DISTINCT map, left(zone, 1) AS area FROM dim_site_boxes)
SELECT d.team_id, d.map, s.area, count(*) AS rounds, count(DISTINCT d.game_id) AS games,
       count(*) FILTER (WHERE d.stack = s.area) AS stacked,
       avg(CASE s.area WHEN 'A' THEN n_a WHEN 'B' THEN n_b ELSE n_c END) AS avg_defenders
FROM fct_defense_setup d JOIN sites s USING (map) GROUP BY ALL;

-- Tells: a skill used by the 10 second mark that goes with a stack on one site far more than usual.
-- The rate is pulled toward the team's usual rate by 8 rounds. Only gaps of 20 points or more are kept:
-- analysis/stack_backtest.py shows smaller ones fade in later games.
CREATE OR REPLACE TABLE mart_stack_tells AS
WITH early AS (
    SELECT d.team_id, d.map, d.game_id, d.stack, f.ability, f.zone
    FROM fct_defense_setup d
    JOIN fct_round_ability f ON f.team_id = d.team_id AND f.game_id = d.game_id AND f.round_num = d.round_num
    WHERE f.first_cast_s <= stack_at_s() AND f.zone <> 'Unknown'
), cells AS (
    SELECT e.team_id, e.map, e.ability, e.zone, m.area, m.stacked / m.rounds AS usual,
           count(*) AS rounds, count(*) FILTER (WHERE e.stack = m.area) AS stacked,
           count(DISTINCT e.game_id) FILTER (WHERE e.stack = m.area) AS games_stacked
    FROM early e JOIN mart_stacks m ON m.team_id = e.team_id AND m.map = e.map
    WHERE m.rounds >= 30 GROUP BY ALL
)
SELECT c.*, a.agent, (c.stacked + 8 * c.usual) / (c.rounds + 8) - c.usual AS gap
FROM cells c JOIN ref_ability_agent a USING (ability)
WHERE c.rounds >= 12 AND c.games_stacked >= 2 AND (c.stacked + 8 * c.usual) / (c.rounds + 8) - c.usual >= 0.20
QUALIFY row_number() OVER (PARTITION BY c.team_id, c.map ORDER BY gap DESC, c.rounds DESC, c.ability, c.zone) <= 4;
