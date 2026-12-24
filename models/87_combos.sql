-- Combos: skills that two or three DIFFERENT agents of one team use within 5 seconds of each other.
-- Live casts only (from barrier drop on), movement skills left out. A part is agent + ability + where it was used from.
CREATE OR REPLACE MACRO combo_window() AS 5;
CREATE OR REPLACE TABLE ref_movement_abilities AS
SELECT unnest(['shrouded-step', 'from-the-shadows', 'tailwind', 'updraft', 'blast-pack', 'gatecrash',
               'rendezvous', 'high-gear', 'light-speed', 'dimensional-drift']) AS ability;

CREATE OR REPLACE TEMP TABLE tmp_parts AS
SELECT tr.team_id, tr.game_id, tr.round_num, tr.map, tr.side, c.agent,
       c.agent || '|' || c.ability || '|' || z.zone AS part, c.round_time_s AS t
FROM fct_ability_casts c
JOIN fct_team_rounds tr USING (game_id, round_num, team_id)
JOIN fct_cast_zones z USING (event_id)
JOIN ref_ability_agent a ON a.ability = c.ability AND a.agent = c.agent
WHERE c.phase = 'live' AND z.zone <> 'Unknown' AND z.zone NOT LIKE 'Attacker %' AND z.zone NOT LIKE 'Defender %'
  AND c.ability NOT IN (SELECT ability FROM ref_movement_abilities);

CREATE OR REPLACE TEMP TABLE tmp_pairs AS
SELECT a.team_id, a.game_id, a.round_num, a.map, a.side, a.part AS p1, b.part AS p2, a.agent AS g1, b.agent AS g2,
       a.t AS t1, b.t AS t2
FROM tmp_parts a
JOIN tmp_parts b ON b.team_id = a.team_id AND b.game_id = a.game_id AND b.round_num = a.round_num
                AND a.agent < b.agent AND abs(a.t - b.t) <= combo_window();

-- One row per team x round x combo: when its first part went off, and each part's delay after that.
CREATE OR REPLACE TABLE fct_combos AS
WITH c AS (
    SELECT team_id, game_id, round_num, map, side, [p1, p2] AS parts, [g1, g2] AS agents, [t1, t2] AS ts FROM tmp_pairs
    UNION ALL
    SELECT p.team_id, p.game_id, p.round_num, p.map, p.side, [p1, p2, x.part], [g1, g2, x.agent], [t1, t2, x.t]
    FROM tmp_pairs p
    JOIN tmp_parts x ON x.team_id = p.team_id AND x.game_id = p.game_id AND x.round_num = p.round_num AND x.agent > p.g2
                    AND greatest(t1, t2, x.t) - least(t1, t2, x.t) <= combo_window()
)
SELECT team_id, game_id, round_num, map, side, parts, any_value(agents) AS agents,
       min(list_min(ts)) AS first_s,
       arg_min(list_transform(ts, lambda v: v - list_min(ts)), list_min(ts)) AS delays
FROM c GROUP BY team_id, game_id, round_num, map, side, parts;

-- Each team's own combos: done in 6+ rounds, in at least half of the games where those agents played, and
-- forecast 10+ points above other teams. analysis/combo_backtest.py shows smaller gaps do not hold up.
CREATE OR REPLACE TABLE mart_combos AS
WITH ag AS (
    SELECT team_id, game_id, round_num, map, side, list_sort(list(DISTINCT agent)) AS five
    FROM fct_team_round_agents GROUP BY ALL
), own AS (
    SELECT team_id, map, side, parts, any_value(agents) AS agents, count(*) AS k, count(DISTINCT game_id) AS games_used,
           median(first_s) AS first_s,
           list_filter([median(delays[1]), median(delays[2]), median(delays[3])], lambda d: d IS NOT NULL) AS delays
    FROM fct_combos GROUP BY ALL HAVING count(*) >= 6 AND count(DISTINCT game_id) >= 2
), n AS (
    SELECT o.team_id, o.map, o.side, o.parts, count(*) AS n, count(DISTINCT a.game_id) AS games
    FROM own o JOIN ag a ON a.team_id = o.team_id AND a.map = o.map AND a.side = o.side AND list_has_all(a.five, o.agents)
    GROUP BY ALL
), fives AS (SELECT map, side, five, team_id, count(*) AS c FROM ag GROUP BY ALL),
groups AS (SELECT DISTINCT map, side, agents FROM own),
ln AS (
    SELECT g.map, g.side, g.agents, sum(f.c) AS c
    FROM groups g JOIN fives f ON f.map = g.map AND f.side = g.side AND list_has_all(f.five, g.agents) GROUP BY ALL
), lk AS (SELECT map, side, parts, count(*) AS k FROM fct_combos GROUP BY ALL),
r AS (
    SELECT o.*, n.n, n.games, (lk.k - o.k) / (ln.c - n.n) AS league
    FROM own o JOIN n USING (team_id, map, side, parts) JOIN lk USING (map, side, parts) JOIN ln USING (map, side, agents)
    WHERE ln.c - n.n >= 100 AND n.games <= 2 * o.games_used
)
SELECT *, habit_forecast(k, n, league) AS forecast FROM r WHERE habit_forecast(k, n, league) - league >= 0.10;
