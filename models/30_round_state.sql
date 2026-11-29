-- Round state at every live in-round event: the feature table for the win-probability model.
-- Perspective is always the ATTACKING team; defender P(win) = 1 - p.
-- Modelling set: valid games, rounds with a winner, live phase (buy phase and post-round excluded).

CREATE OR REPLACE TABLE fct_round_state AS
WITH ev AS (
    SELECT e.series_id, e.game_id, e.round_num, e.event_id, e.occurred_at, e.type,
           e.round_time_s, e.post_plant, e.env_seq, e.ev_idx, e.session
    FROM fct_events e
    WHERE e.phase = 'live' AND e.round_time_s >= 0
),
side AS (
    SELECT game_id, round_num, team_id, side FROM dim_round_teams
),
alive AS (
    SELECT p.event_id,
           count(*) FILTER (WHERE s.side = 'attacker' AND p.alive)              AS att_alive,
           count(*) FILTER (WHERE s.side = 'defender' AND p.alive)              AS def_alive,
           coalesce(sum(p.loadout_value) FILTER (WHERE s.side = 'attacker' AND p.alive), 0) AS att_alive_loadout,
           coalesce(sum(p.loadout_value) FILTER (WHERE s.side = 'defender' AND p.alive), 0) AS def_alive_loadout
    FROM raw_positions p
    JOIN side s ON s.game_id = p.game_id AND s.round_num = p.round_num AND s.team_id = p.team_id
    WHERE p.event_id IN (SELECT event_id FROM ev)
    GROUP BY p.event_id
),
rnd AS (
    SELECT r.game_id, r.round_num, r.map, r.patch, r.plant_at, r.winner_team_id,
           max(CASE WHEN t.side = 'attacker' THEN t.team_id END)      AS att_team_id,
           max(CASE WHEN t.side = 'defender' THEN t.team_id END)      AS def_team_id,
           max(CASE WHEN t.side = 'attacker' THEN t.team_loadout END) AS att_start_loadout,
           max(CASE WHEN t.side = 'defender' THEN t.team_loadout END) AS def_start_loadout
    FROM dim_rounds r
    JOIN dim_round_teams t USING (game_id, round_num)
    WHERE r.valid AND r.winner_team_id IS NOT NULL
    GROUP BY ALL
)
SELECT
    ev.series_id, ev.game_id, ev.round_num, ev.event_id, ev.occurred_at, ev.type,
    ev.session, ev.env_seq, ev.ev_idx,
    rnd.map, rnd.patch, rnd.att_team_id, rnd.def_team_id,
    a.att_alive, a.def_alive, a.att_alive - a.def_alive AS alive_diff,
    a.att_alive_loadout, a.def_alive_loadout,
    rnd.att_start_loadout, rnd.def_start_loadout,
    ev.round_time_s,
    ev.post_plant,
    CASE WHEN ev.post_plant THEN date_diff('millisecond', rnd.plant_at, ev.occurred_at) / 1000.0 END
        AS since_plant_s,
    (rnd.winner_team_id = rnd.att_team_id) AS att_won
FROM ev
JOIN rnd USING (game_id, round_num)
JOIN alive a USING (event_id)
WHERE a.att_alive + a.def_alive > 0;
