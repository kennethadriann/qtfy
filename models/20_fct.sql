-- Event facts, restricted to real (non-rolled-back) rounds.

CREATE OR REPLACE TABLE fct_events AS
SELECT e.*,
       date_diff('millisecond', r.live_at, e.occurred_at) / 1000.0 AS round_time_s,
       CASE WHEN r.plant_at IS NOT NULL AND e.occurred_at >= r.plant_at THEN true ELSE false END AS post_plant
FROM raw_events e
JOIN dim_rounds r USING (game_id, round_num);

CREATE OR REPLACE TABLE fct_ability_casts AS
SELECT
    e.series_id, e.game_id, e.round_num, e.event_id, e.occurred_at, e.phase, e.round_time_s,
    e.post_plant, e.actor_id AS player_id, e.actor_team_id AS team_id, e.actor_side AS side,
    e.ability, rp.agent,
    coalesce(s.x, e.actor_x) AS x, coalesce(s.y, e.actor_y) AS y, s.z,
    s.view_x, s.view_y, s.view_z, s.vel_x, s.vel_y, s.slot, s.quality,
    s.grid_event_id IS NOT NULL AS has_supplement
FROM fct_events e
LEFT JOIN raw_supplement s ON s.grid_event_id = e.event_id
LEFT JOIN dim_round_players rp
       ON rp.game_id = e.game_id AND rp.round_num = e.round_num AND rp.player_id = e.actor_id
WHERE e.type = 'player-used-ability';

CREATE OR REPLACE TABLE fct_damage AS
SELECT
    e.series_id, e.game_id, e.round_num, e.event_id, e.occurred_at, e.round_time_s, e.type,
    e.actor_id AS attacker_id, e.actor_team_id AS attacker_team_id, e.actor_side AS attacker_side,
    e.target_id AS victim_id, e.target_team_id AS victim_team_id,
    e.damage_source AS source, e.damage_amount AS amount,
    e.actor_x AS attacker_x, e.actor_y AS attacker_y, e.target_x AS victim_x, e.target_y AS victim_y
FROM fct_events e
WHERE e.type IN ('player-damaged-player', 'player-teamdamaged-player', 'player-selfdamaged-player');

CREATE OR REPLACE TABLE fct_kills AS
SELECT
    e.series_id, e.game_id, e.round_num, e.event_id, e.occurred_at, e.round_time_s, e.type,
    e.actor_id AS killer_id, e.actor_team_id AS killer_team_id, e.actor_side AS killer_side,
    e.target_id AS victim_id, e.target_team_id AS victim_team_id, e.target_side AS victim_side,
    e.kill_weapon AS weapon,
    e.actor_x AS killer_x, e.actor_y AS killer_y, e.target_x AS victim_x, e.target_y AS victim_y
FROM fct_events e
WHERE e.type IN ('player-killed-player', 'player-teamkilled-player', 'player-selfkilled-player');

CREATE OR REPLACE VIEW fct_player_positions AS
SELECT p.* FROM raw_positions p JOIN dim_rounds r USING (game_id, round_num);
