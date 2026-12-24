-- What followed a habit: the next enemy kill after the round's first cast, and whether it was first blood.
-- Set-up casts go down before anyone can fight, so for them "after" starts when barriers drop.
-- This is what FOLLOWED, not what the ability caused. Across all teams first blood splits 50/50.
CREATE OR REPLACE TABLE fct_what_next AS
WITH k AS (
    SELECT game_id, round_num, killer_team_id, round_time_s FROM fct_kills
    WHERE type = 'player-killed-player' AND killer_team_id <> victim_team_id AND round_time_s >= 0
)
SELECT f.team_id, f.game_id, f.round_num, f.map, f.side, f.ability, f.zone, f.first_cast_s,
       arg_min(k.killer_team_id = f.team_id, k.round_time_s)
           FILTER (WHERE k.round_time_s >= greatest(f.first_cast_s, 0)) AS next_kill_ours,   -- NULL: nobody died after it
       min(k.round_time_s) FILTER (WHERE k.round_time_s >= greatest(f.first_cast_s, 0)) AS next_kill_s,
       count(k.round_time_s) FILTER (WHERE k.round_time_s < greatest(f.first_cast_s, 0)) = 0 AS before_first_blood
FROM fct_round_ability f
LEFT JOIN k ON k.game_id = f.game_id AND k.round_num = f.round_num
GROUP BY ALL;

-- Per habit: rounds where it came before first blood, and how many of those first bloods the team got.
CREATE OR REPLACE TABLE mart_what_next AS
SELECT team_id, map, side, ability, zone,
       count(*) FILTER (WHERE before_first_blood AND next_kill_ours IS NOT NULL) AS opening_rounds,
       count(*) FILTER (WHERE before_first_blood AND next_kill_ours) AS opening_won
FROM fct_what_next GROUP BY ALL;
