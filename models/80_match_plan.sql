-- Match plan inputs, all team × map level: where their traps go, where a team plants, and whether the
-- line-up we have habits for is still the one they play.

CREATE OR REPLACE TABLE ref_trap_abilities AS   -- sentinel traps, cameras and turrets only (no smokes)
SELECT unnest(['trapwire', 'cyber-cage', 'spycam', 'alarmbot', 'turret', 'nanoswarm', 'trademark',
               'shear', 'razorvine', 'sonic-sensor']) AS ability;

-- Per defence round: was at least one trap down in each site area before barriers dropped or in the
-- first 20 s? Position is where the caster stood. Rounds without a trap agent are left out.
CREATE OR REPLACE TABLE fct_trap_game AS
WITH base AS (
    SELECT DISTINCT p.team_id, p.game_id, p.map, p.round_num
    FROM fct_team_round_agents p
    JOIN ref_ability_agent aa ON aa.agent = p.agent
    JOIN ref_trap_abilities t ON t.ability = aa.ability
    WHERE p.side = 'defender'
),
hits AS (
    SELECT DISTINCT c.team_id, c.game_id, c.round_num, left(z.zone, 1) AS area
    FROM fct_ability_casts c
    JOIN ref_trap_abilities t ON t.ability = c.ability
    JOIN fct_cast_zones z ON z.event_id = c.event_id
    WHERE c.side = 'defender' AND regexp_matches(z.zone, '^[ABC] ')
      AND (c.phase = 'buy' OR (c.phase = 'live' AND c.round_time_s <= 20))
),
areas AS (SELECT map, left(zone, 1) AS area FROM dim_site_boxes)
SELECT b.team_id, b.game_id, b.map, g.started_at, a.area, count(*) AS n, count(h.area) AS k
FROM base b
JOIN areas a USING (map)
JOIN dim_games g USING (game_id)
LEFT JOIN hits h ON h.team_id = b.team_id AND h.game_id = b.game_id AND h.round_num = b.round_num AND h.area = a.area
GROUP BY ALL;

-- Same "last 5 games" window everywhere below: recent enough to be this team, long enough to count.
CREATE OR REPLACE TABLE mart_trap_areas AS
SELECT team_id, map, area, sum(n) AS rounds, sum(k) AS rounds_with_trap, sum(k) / sum(n) AS trap_rate,
       count(*) AS games
FROM (SELECT * FROM fct_trap_game
      QUALIFY row_number() OVER (PARTITION BY team_id, map, area ORDER BY started_at DESC) <= 5)
GROUP BY ALL;

CREATE OR REPLACE TABLE fct_plant_game AS
SELECT tr.team_id, tr.game_id, tr.map, g.started_at, left(b.zone, 1) AS area, count(DISTINCT tr.round_num) AS plants
FROM fct_events e
JOIN fct_team_rounds tr ON tr.game_id = e.game_id AND tr.round_num = e.round_num AND tr.side = 'attacker'
JOIN dim_games g ON g.game_id = e.game_id
JOIN dim_site_boxes b ON b.map = tr.map AND e.actor_x BETWEEN b.x0 AND b.x1 AND e.actor_y BETWEEN b.y0 AND b.y1
WHERE e.type = 'player-completed-plantBomb'
GROUP BY ALL;

CREATE OR REPLACE TABLE mart_plant_areas AS
WITH recent AS (
    SELECT team_id, map, game_id FROM (SELECT DISTINCT team_id, map, game_id FROM fct_team_rounds)
    JOIN dim_games g USING (game_id, map)
    QUALIFY row_number() OVER (PARTITION BY team_id, map ORDER BY g.started_at DESC) <= 5
)
SELECT p.team_id, p.map, p.area, sum(p.plants) AS plants
FROM fct_plant_game p JOIN recent USING (team_id, map, game_id)
GROUP BY ALL;

-- Who they play now: agents over the last 3 games on the map, never one game's line-up or its date,
-- because shipped data must stay at team × map level. Needs at least 2 games.
CREATE OR REPLACE TABLE mart_lineup AS
WITH comp AS (
    SELECT p.team_id, p.map, p.game_id, g.started_at, list(DISTINCT p.agent ORDER BY p.agent) AS agents
    FROM fct_team_round_agents p JOIN dim_games g USING (game_id) GROUP BY ALL
),
r AS (SELECT *, row_number() OVER (PARTITION BY team_id, map ORDER BY started_at DESC, game_id) AS rn FROM comp),
ever AS (SELECT team_id, map, list_distinct(flatten(list(agents))) AS seen, count(*) AS games,
                max(started_at) AS last_at FROM r GROUP BY ALL),
recent AS (SELECT team_id, map, count(*) AS recent_games, count(DISTINCT agents) = 1 AS settled
           FROM r WHERE rn <= 3 GROUP BY ALL),
seen AS (
    SELECT team_id, map, list({'agent': agent, 'games': n} ORDER BY n DESC, agent) AS lineup, list(agent) AS agents
    FROM (SELECT team_id, map, agent, count(*) AS n
          FROM (SELECT team_id, map, unnest(agents) AS agent FROM r WHERE rn <= 3) GROUP BY ALL)
    GROUP BY ALL
)
SELECT e.team_id, e.map, s.lineup, rc.recent_games, rc.settled,
       date_part('year', e.last_at)::INT AS season,
       e.last_at < now() - INTERVAL 6 MONTH AS stale,
       list_sort(list_filter(e.seen, lambda a: NOT list_contains(s.agents, a))) AS dropped
FROM ever e JOIN recent rc USING (team_id, map) JOIN seen s USING (team_id, map)
WHERE e.games >= 2;
