-- Forecast of every utility habit for every past game, using ONLY games that started earlier.
-- This one definition drives the sealed briefs, the scorecard and the confidence labels.
--
--   forecast = habit_forecast(), labels = habit_label(), both defined in 60_mart_utility.sql
--
-- own history  : this team, map and side, rounds where they fielded the agent
-- league rate  : every OTHER team on that map and side, rounds with the agent, earlier games only
-- strictness   : every window ends before the target game's start time

-- Dense: one row per team game on the map for every habit the team ever showed there, n = 0 when the
-- agent was not fielded, so a brief can be written without knowing who will play.
CREATE OR REPLACE TABLE fct_habit_game AS
WITH games AS (
    SELECT DISTINCT p.team_id, p.game_id, p.map, p.side, g.started_at
    FROM fct_team_round_agents p JOIN dim_games g USING (game_id)
),
played AS (
    SELECT team_id, game_id, side, agent, count(*) AS n FROM fct_team_round_agents GROUP BY ALL
),
used AS (
    SELECT team_id, game_id, map, side, agent, ability, zone, count(*) AS k,
           sum(setup_casts) AS setup_casts, sum(casts) AS casts
    FROM fct_round_ability
    WHERE zone <> 'Unknown' AND zone NOT LIKE 'Attacker %' AND zone NOT LIKE 'Defender %'
    GROUP BY ALL
),
cells AS (SELECT DISTINCT team_id, map, side, agent, ability, zone FROM used)
SELECT g.team_id, g.game_id, g.map, g.side, c.agent, g.started_at, c.ability, c.zone,
       coalesce(p.n, 0) AS n,
       least(coalesce(u.k, 0), coalesce(p.n, 0)) AS k,   -- least() skips NULLs in DuckDB: coalesce first
       coalesce(u.setup_casts, 0) AS setup_casts, coalesce(u.casts, 0) AS casts
FROM games g
JOIN cells c USING (team_id, map, side)
LEFT JOIN played p USING (team_id, game_id, side, agent)
LEFT JOIN used u USING (team_id, game_id, side, agent, ability, zone);

CREATE OR REPLACE TABLE fct_habit_forecast AS
WITH own AS (
    SELECT *,
           coalesce(sum(n) OVER w, 0) AS prior_n, coalesce(sum(k) OVER w, 0) AS prior_k,
           coalesce(sum((n > 0)::INT) OVER w, 0) AS prior_games,
           coalesce(sum((k > 0)::INT) OVER w, 0) AS prior_games_used,
           coalesce(sum(setup_casts) OVER w, 0) / nullif(sum(casts) OVER w, 0) AS prior_setup_share,
           -- fielded in any of the team's previous 3 games on this map?
           coalesce(max(n) OVER (PARTITION BY team_id, map, side, agent, ability, zone ORDER BY started_at
                                 ROWS BETWEEN 3 PRECEDING AND 1 PRECEDING), 0) > 0 AS agent_recent
    FROM fct_habit_game
    WINDOW w AS (PARTITION BY team_id, map, side, agent, ability, zone ORDER BY started_at
                 RANGE BETWEEN UNBOUNDED PRECEDING AND INTERVAL 1 SECOND PRECEDING)
),
lg_n AS (   -- rounds with the agent, whole league, by game start
    SELECT map, side, agent, started_at, sum(n) AS n
    FROM (SELECT p.team_id, p.game_id, p.map, p.side, p.agent, g.started_at, count(*) AS n
          FROM fct_team_round_agents p JOIN dim_games g USING (game_id) GROUP BY ALL)
    GROUP BY ALL
),
lg_k AS (
    SELECT map, side, agent, ability, zone, started_at, sum(k) AS k FROM fct_habit_game GROUP BY ALL
),
lg_n_cum AS (
    SELECT map, side, agent, started_at,
           sum(n) OVER (PARTITION BY map, side, agent ORDER BY started_at) AS cum_n FROM lg_n
),
lg_k_cum AS (
    SELECT map, side, agent, ability, zone, started_at,
           sum(k) OVER (PARTITION BY map, side, agent, ability, zone ORDER BY started_at) AS cum_k FROM lg_k
),
joined AS (
    SELECT o.*, coalesce(ln.cum_n, 0) - o.prior_n AS lg_n, coalesce(lk.cum_k, 0) - o.prior_k AS lg_k
    FROM own o
    ASOF LEFT JOIN lg_n_cum ln ON ln.map = o.map AND ln.side = o.side AND ln.agent = o.agent
                              AND ln.started_at < o.started_at
    ASOF LEFT JOIN lg_k_cum lk ON lk.map = o.map AND lk.side = o.side AND lk.agent = o.agent
                              AND lk.ability = o.ability AND lk.zone = o.zone AND lk.started_at < o.started_at
)
SELECT *, k / nullif(n, 0) AS actual, lg_k / nullif(lg_n, 0) AS league,
       habit_forecast(prior_k, prior_n, lg_k / nullif(lg_n, 0)) AS forecast,
       habit_label(habit_forecast(prior_k, prior_n, lg_k / nullif(lg_n, 0)),
                   lg_k / nullif(lg_n, 0), prior_games, prior_games_used, agent_recent) AS confidence
FROM joined;

-- Every call a brief would have made: one per ability, biggest gap to other teams first, max 5 a side.
-- outcome 'right' = the match landed closer to our number than to a normal team's number.
CREATE OR REPLACE TABLE mart_brief_calls AS
WITH pick AS (
    SELECT *, row_number() OVER (PARTITION BY team_id, game_id, side, ability ORDER BY forecast - league DESC, zone) AS r1
    FROM fct_habit_forecast
    WHERE confidence IN ('solid', 'maybe') AND lg_n >= 100
),
top AS (
    SELECT *, row_number() OVER (PARTITION BY team_id, game_id, side ORDER BY forecast - league DESC, ability) AS call_rank
    FROM pick WHERE r1 = 1
)
SELECT * EXCLUDE (r1),
       CASE WHEN n < 5 THEN 'not_tested'
            WHEN abs(k / n - forecast) < abs(k / n - league) THEN 'right' ELSE 'wrong' END AS outcome
FROM top WHERE call_rank <= 5;
