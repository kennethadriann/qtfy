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

-- Nearest callout for each ability cast (caster position at cast time; supplement position when joined).
CREATE OR REPLACE TABLE fct_cast_zones AS
SELECT a.event_id, arg_min(z.zone, (a.x - z.x)^2 + (a.y - z.y)^2) AS zone,
       sqrt(min((a.x - z.x)^2 + (a.y - z.y)^2)) AS zone_dist
FROM fct_ability_casts a
JOIN dim_games g USING (game_id)
JOIN dim_callouts z ON z.map = g.map
WHERE a.x IS NOT NULL
GROUP BY a.event_id;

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
