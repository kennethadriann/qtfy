-- Which way a team usually aims its scans: one main direction per habit (team x map x side x ability x zone).
-- Only the aim at the moment of the cast is in the data. Where an arrow or haunt lands is not, and nor is who it reveals.
CREATE OR REPLACE TABLE ref_scan_abilities AS SELECT unnest(['recon-bolt', 'haunt']) AS ability;
CREATE OR REPLACE MACRO aim_window() AS 15;   -- degrees either side of the main direction
CREATE OR REPLACE MACRO aim_gap(a, b) AS abs((a - b + 540) % 360 - 180);

-- First cast of the round from that spot, aim in degrees (0 = +x, counter-clockwise, game coordinates).
CREATE OR REPLACE TABLE fct_scan_aim AS
SELECT tr.team_id, c.game_id, c.round_num, tr.map, tr.side, c.ability, z.zone,
       arg_min((degrees(atan2(c.view_y, c.view_x)) + 360) % 360, c.round_time_s) AS aim,
       arg_min(c.x, c.round_time_s) AS x, arg_min(c.y, c.round_time_s) AS y
FROM fct_ability_casts c
JOIN ref_scan_abilities USING (ability)
JOIN fct_team_rounds tr ON tr.game_id = c.game_id AND tr.round_num = c.round_num AND tr.team_id = c.team_id
JOIN fct_cast_zones z ON z.event_id = c.event_id
WHERE c.phase IN ('buy', 'live') AND c.has_supplement AND c.view_x IS NOT NULL AND z.zone <> 'Unknown'
GROUP BY ALL;

-- The main direction: the scan with the most of the team's other scans within 15 degrees. The share is pulled
-- toward other teams' share by 8 rounds, and kept only from 60%: analysis/scan_backtest.py, "we said" vs "happened".
CREATE OR REPLACE TABLE mart_scans AS
WITH hits AS (
    SELECT a.game_id, a.round_num, a.team_id, a.map, a.side, a.ability, a.zone, a.aim, count(*) AS k, count(DISTINCT b.game_id) AS games,
           avg((b.aim - a.aim + 540) % 360 - 180) AS turn, median(b.x) AS x, median(b.y) AS y
    FROM fct_scan_aim a JOIN fct_scan_aim b USING (team_id, map, side, ability, zone)
    WHERE aim_gap(a.aim, b.aim) <= aim_window() GROUP BY ALL
), best AS (
    SELECT * EXCLUDE (game_id, round_num, turn), (aim + turn + 360) % 360 AS mean_aim FROM hits
    QUALIFY row_number() OVER (PARTITION BY team_id, map, side, ability, zone ORDER BY k DESC, aim) = 1
), n AS (
    SELECT team_id, map, side, ability, zone, count(*) AS n FROM fct_scan_aim GROUP BY ALL
), others AS (
    SELECT b.team_id, b.map, b.side, b.ability, b.zone, count(*) AS n,
           avg((aim_gap(b.aim, f.aim) <= aim_window())::INT) AS rate
    FROM best b JOIN fct_scan_aim f ON f.map = b.map AND f.side = b.side AND f.ability = b.ability AND f.zone = b.zone
                                   AND f.team_id <> b.team_id
    GROUP BY ALL
)
SELECT b.*, n.n, o.rate AS others, (b.k + 8 * o.rate) / (n.n + 8) AS share
FROM best b JOIN n USING (team_id, map, side, ability, zone) JOIN others o USING (team_id, map, side, ability, zone)
WHERE n.n >= 8 AND b.games >= 2 AND o.n >= 20 AND b.k >= 0.6 * n.n AND (b.k + 8 * o.rate) / (n.n + 8) >= 0.6;
