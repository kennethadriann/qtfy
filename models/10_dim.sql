-- Core dimensions. Rolled-back (abandoned) games are excluded everywhere via dim_games.

CREATE OR REPLACE TABLE dim_games AS
WITH g AS (
    SELECT rg.*, row_number() OVER (PARTITION BY game_id, team_id ORDER BY session DESC) AS rn
    FROM raw_games rg
    WHERE game_id NOT IN (SELECT game_id FROM raw_rollbacks WHERE game_id IS NOT NULL)
)
SELECT
    g.series_id, g.game_id, any_value(g.session) AS session, any_value(g.game_number) AS game_number,
    any_value(g.map) AS map, any_value(g.patch) AS patch, any_value(g.started_at) AS started_at,
    any_value(g.finished) AS finished,
    coalesce(any_value(mg.session_valid) = 'True', any_value(g.series_valid)) AS valid,
    any_value(ms.event) AS event, any_value(ms.stage) AS stage,
    max(CASE WHEN g.won THEN g.team_id END) AS winner_team_id,
    count(*) AS n_teams
FROM g
LEFT JOIN meta_games mg ON mg.game_id = g.game_id
LEFT JOIN meta_series ms ON ms.series_id = g.series_id
WHERE g.rn = 1
GROUP BY g.series_id, g.game_id;

CREATE OR REPLACE TABLE dim_game_teams AS
SELECT DISTINCT ON (rg.game_id, rg.team_id)
    rg.series_id, rg.game_id, rg.team_id, rg.team_name, rg.score, rg.won,
    coalesce(mt.name, rg.team_name) AS team_canonical
FROM raw_games rg
JOIN dim_games dg USING (game_id)
LEFT JOIN meta_teams mt ON mt.team_id = rg.team_id
ORDER BY rg.game_id, rg.team_id, rg.session DESC;

-- One row per round. If a round number was restarted, keep the last attempt.
CREATE OR REPLACE TABLE dim_rounds AS
SELECT DISTINCT ON (r.game_id, r.round_num)
    r.series_id, r.game_id, r.round_num, r.started_at, r.live_at, r.won_at, r.ended_at,
    r.plant_at, r.winner_team_id, r.win_type,
    date_diff('millisecond', r.live_at, r.won_at) / 1000.0 AS live_seconds,
    dg.map, dg.patch, dg.valid
FROM raw_rounds r
JOIN dim_games dg USING (game_id)
WHERE r.round_num IS NOT NULL
ORDER BY r.game_id, r.round_num, r.started_at DESC;

-- Player × round at the moment buy phase ends (agent, side, loadout).
CREATE OR REPLACE TABLE dim_round_players AS
SELECT DISTINCT ON (rp.game_id, rp.round_num, rp.player_id)
    rp.series_id, rp.game_id, rp.round_num, rp.team_id, rp.team_side AS side,
    rp.player_id, rp.player_name, rp.agent, rp.money, rp.loadout_value, rp.armor
FROM raw_round_players rp
JOIN dim_rounds dr USING (game_id, round_num)
ORDER BY rp.game_id, rp.round_num, rp.player_id,
         (rp.snapshot = 'live_start') DESC, rp.at DESC;

-- Team × round: side, economy, outcome.
CREATE OR REPLACE TABLE dim_round_teams AS
SELECT
    p.series_id, p.game_id, p.round_num, p.team_id, any_value(p.side) AS side,
    sum(p.loadout_value) AS team_loadout, sum(p.money) AS team_money, count(*) AS n_players,
    list(p.agent ORDER BY p.agent) AS comp,
    bool_or(r.winner_team_id = p.team_id) AS won
FROM dim_round_players p
JOIN dim_rounds r USING (game_id, round_num)
GROUP BY ALL;
