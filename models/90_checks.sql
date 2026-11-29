-- Sanity checks: rounds parsed vs final box score (from the feed's last full state and meta/games.csv).

CREATE OR REPLACE TABLE chk_round_counts AS
WITH parsed AS (
    SELECT game_id, winner_team_id AS team_id, count(*) AS rounds_won
    FROM dim_rounds GROUP BY ALL
)
SELECT gt.series_id, gt.game_id, gt.team_id, gt.team_name, gt.score AS final_score,
       coalesce(p.rounds_won, 0) AS parsed_rounds_won,
       gt.score = coalesce(p.rounds_won, 0) AS ok
FROM dim_game_teams gt
LEFT JOIN parsed p USING (game_id, team_id);

CREATE OR REPLACE TABLE chk_summary AS
SELECT
    (SELECT count(DISTINCT series_id) FROM dim_games) AS series,
    (SELECT count(*) FROM dim_games) AS games,
    (SELECT count(*) FROM dim_games WHERE valid) AS valid_games,
    (SELECT count(*) FROM dim_rounds) AS rounds,
    (SELECT count(*) FROM fct_ability_casts) AS casts,
    (SELECT avg(has_supplement::int) FROM fct_ability_casts) AS supplement_join_rate,
    (SELECT count(*) FROM chk_round_counts WHERE NOT ok) AS team_games_score_mismatch,
    (SELECT count(*) FROM dim_rounds WHERE winner_team_id IS NULL) AS rounds_without_winner,
    (SELECT count(*) FROM meta_games mg WHERE mg.game_id NOT IN (SELECT game_id FROM dim_games)) AS meta_games_missing;
