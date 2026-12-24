-- Callout zones from the cached valorant-api map data (assets/, not GRID data).
-- Same x/y frame as GRID positions. Zone label = "<super> <region>", e.g. "B Main", "Mid Top".

CREATE OR REPLACE TABLE dim_callouts AS
WITH c AS (
    SELECT slug AS map, unnest(callouts) AS c
    FROM read_json('{{ASSETS}}/maps/maps_index.json', format = 'array')
)
SELECT map,
       c.super AS super_region, c.region AS region,
       CASE
           WHEN c.super = 'Attacker Side' THEN 'Attacker ' || c.region
           WHEN c.super = 'Defender Side' THEN 'Defender ' || c.region
           ELSE c.super || ' ' || c.region
       END AS zone,
       c.x::DOUBLE AS x, c.y::DOUBLE AS y
FROM c;

-- Plant area per site: the box holding 90% of real plants. One point cannot describe a whole site,
-- so "nearest callout" alone pushes casts made on site into Main or Back.
CREATE OR REPLACE TABLE dim_site_boxes AS
WITH plants AS (
    SELECT g.map, e.event_id, any_value(e.actor_x) AS x, any_value(e.actor_y) AS y,
           arg_min(z.super_region, (e.actor_x - z.x)^2 + (e.actor_y - z.y)^2) AS site
    FROM fct_events e
    JOIN dim_games g USING (game_id)
    JOIN dim_callouts z ON z.map = g.map
    WHERE e.type = 'player-completed-plantBomb' AND e.actor_x IS NOT NULL
    GROUP BY g.map, e.event_id
)
SELECT map, site || ' Site' AS zone, count(*) AS plants,
       quantile_cont(x, 0.05) AS x0, quantile_cont(x, 0.95) AS x1,
       quantile_cont(y, 0.05) AS y0, quantile_cont(y, 0.95) AS y1
FROM plants WHERE site IN ('A', 'B', 'C')
GROUP BY ALL HAVING count(*) >= 50;

-- Zone of each ability cast: the site when the caster stands in its plant area, else the nearest
-- callout. It is the CASTER's position at cast time, not where the ability lands.
CREATE OR REPLACE TABLE fct_cast_zones AS
WITH near AS (
    SELECT a.event_id, g.map, any_value(a.x) AS x, any_value(a.y) AS y,
           arg_min(z.zone, (a.x - z.x)^2 + (a.y - z.y)^2) AS zone,
           sqrt(min((a.x - z.x)^2 + (a.y - z.y)^2)) AS zone_dist
    FROM fct_ability_casts a
    JOIN dim_games g USING (game_id)
    JOIN dim_callouts z ON z.map = g.map
    WHERE a.x IS NOT NULL
    GROUP BY a.event_id, g.map
)
SELECT n.event_id, coalesce(any_value(b.zone), any_value(n.zone)) AS zone,
       any_value(n.zone_dist) AS zone_dist
FROM near n
LEFT JOIN dim_site_boxes b
       ON b.map = n.map AND n.x BETWEEN b.x0 AND b.x1 AND n.y BETWEEN b.y0 AND b.y1
GROUP BY n.event_id;

-- Damaging utility: where it landed (victim position), the best landing proxy we have.
CREATE OR REPLACE TABLE fct_ability_hits AS
WITH abil AS (SELECT DISTINCT ability FROM fct_ability_casts WHERE ability IS NOT NULL)
SELECT d.*, g.map,
       arg_min(z.zone, (d.victim_x - z.x)^2 + (d.victim_y - z.y)^2) AS victim_zone
FROM fct_damage d
JOIN abil ON abil.ability = d.source
JOIN dim_games g USING (game_id)
JOIN dim_callouts z ON z.map = g.map
WHERE d.type = 'player-damaged-player' AND d.victim_x IS NOT NULL
GROUP BY ALL;
