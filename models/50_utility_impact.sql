-- Utility impact: did the cast move the round toward the caster's team?
--
-- delta10(s)   = WP(attackers) at the last state <= t+10s in the same round  - WP at s
--                (if the round is won within 10s, the outcome 1/0 is used instead)
-- expected(s)  = mean delta10 of NON-cast states in the same context bucket
--                (map, att_alive, def_alive, post_plant, 15s time bucket)
-- impact(cast) = (delta10 - expected) from the CASTER's side (sign flipped for defenders)
-- WP comes from out-of-fold predictions (fct_winprob), never in-sample.

CREATE OR REPLACE TABLE fct_state_delta AS
WITH s AS (
    SELECT rs.series_id, rs.game_id, rs.round_num, rs.event_id, rs.occurred_at, rs.type,
           rs.map, rs.att_alive, rs.def_alive, rs.post_plant, rs.round_time_s, rs.att_won,
           w.p_att,
           rs.occurred_at + INTERVAL 10 SECOND AS horizon
    FROM fct_round_state rs JOIN fct_winprob w USING (event_id)
),
fut AS (
    SELECT s.event_id, f.p_att AS p_future
    FROM s
    ASOF JOIN (SELECT game_id, round_num, occurred_at, p_att FROM s) f
      ON f.game_id = s.game_id AND f.round_num = s.round_num AND f.occurred_at <= s.horizon
)
SELECT s.*,
       CASE WHEN r.won_at <= s.horizon THEN s.att_won::INT::DOUBLE ELSE fut.p_future END AS p_10s,
       (CASE WHEN r.won_at <= s.horizon THEN s.att_won::INT::DOUBLE ELSE fut.p_future END) - s.p_att AS delta10,
       least(floor(s.round_time_s / 15), 7)::INT AS t_bucket
FROM s
JOIN fut USING (event_id)
JOIN dim_rounds r USING (game_id, round_num);

-- Map-specific baseline, falling back to the all-maps bucket when the map bucket is thin (<1000 states).
CREATE OR REPLACE TABLE ref_context_delta AS
WITH m AS (
    SELECT map, att_alive, def_alive, post_plant, t_bucket,
           avg(delta10) AS exp_delta10, count(*) AS n_states
    FROM fct_state_delta WHERE type <> 'player-used-ability' GROUP BY ALL
),
a AS (
    SELECT att_alive, def_alive, post_plant, t_bucket,
           avg(delta10) AS exp_delta10_all, count(*) AS n_states_all
    FROM fct_state_delta WHERE type <> 'player-used-ability' GROUP BY ALL
)
SELECT m.map, m.att_alive, m.def_alive, m.post_plant, m.t_bucket, m.n_states,
       CASE WHEN m.n_states >= 1000 THEN m.exp_delta10 ELSE a.exp_delta10_all END AS exp_delta10,
       m.n_states < 1000 AS used_fallback
FROM m JOIN a USING (att_alive, def_alive, post_plant, t_bucket);

CREATE OR REPLACE TABLE fct_cast_impact AS
SELECT
    a.series_id, a.game_id, a.round_num, a.event_id, a.occurred_at, a.round_time_s, a.post_plant,
    a.player_id, a.team_id, a.side, a.agent, a.ability, a.slot,
    sd.map, z.zone, sd.att_alive, sd.def_alive,
    CASE WHEN a.side = 'attacker' THEN sd.p_att ELSE 1 - sd.p_att END AS wp_before,
    CASE WHEN a.side = 'attacker' THEN sd.delta10 ELSE -sd.delta10 END AS delta10,
    CASE WHEN a.side = 'attacker' THEN 1 ELSE -1 END
        * (sd.delta10 - coalesce(rc.exp_delta10, 0)) AS impact,
    rt.won AS round_won
FROM fct_ability_casts a
JOIN fct_state_delta sd USING (event_id)
LEFT JOIN ref_context_delta rc
       ON rc.map = sd.map AND rc.att_alive = sd.att_alive AND rc.def_alive = sd.def_alive
      AND rc.post_plant = sd.post_plant AND rc.t_bucket = sd.t_bucket
LEFT JOIN fct_cast_zones z USING (event_id)
LEFT JOIN dim_round_teams rt
       ON rt.game_id = a.game_id AND rt.round_num = a.round_num AND rt.team_id = a.team_id
WHERE a.ability IS NOT NULL;
