-- mart_utility_impact: team × map × side × ability × zone (zone = 'ALL' rollup).
--
-- What the data supports (see docs/METHODOLOGY.md, "What is measurable"):
--   * USAGE differs between teams far beyond noise -> team tendencies are the scouting "tell".
--   * LEAGUE-wide impact per map × side × ability × zone is well estimated.
--   * TEAM-specific impact barely differs from league beyond noise -> shown only after
--     empirical-Bayes shrinkage toward the league mean (tau² estimated per granularity level).
--
-- Uncertainty is clustered by ROUND (casts averaged within a round first). Per-cell variance is
-- pooled toward the league variance (5 pseudo-rounds). Maps with < 20 series are excluded.
--
-- Confidence labels (defined once here; insight templates read them):
--   usage_confidence         : solid rounds_played >= 20 · maybe >= 8 · too_few
--   usage_edge_confidence    : habit_label(), calibrated on strictly earlier games (70_forecast.sql)
--   league_impact_confidence : solid league_rounds_with_cast >= 200 and 95% CI excludes 0 · maybe >= 50 · too_few
--   impact_confidence (team) : solid rounds_priced >= 20 and shrunk 95% CI excludes 0 · maybe >= 10 · too_few

-- The forecast for a habit: own rate pulled toward the league by 30 rounds of league play.
CREATE OR REPLACE MACRO habit_forecast(k, n, league) AS (k + 30 * coalesce(league, 0)) / (n + 30);
-- The label is about the FUTURE: how far above other teams we expect them to be next time. Thresholds were
-- set from fct_habit_forecast, where every forecast uses earlier games only (docs/METHODOLOGY.md).
CREATE OR REPLACE MACRO habit_label(forecast, league, games, games_used, agent_recent) AS
    CASE WHEN league IS NULL OR games < 2 OR NOT agent_recent THEN 'too_few'
         WHEN forecast - league >= 0.20 AND games_used >= 0.75 * games THEN 'solid'
         WHEN forecast - league >= 0.10 AND games_used >= 0.50 * games THEN 'maybe'
         ELSE 'too_few' END;

CREATE OR REPLACE TABLE dim_teams AS
SELECT DISTINCT ON (gt.team_id) gt.team_id, gt.team_canonical AS team_name
FROM dim_game_teams gt JOIN dim_games g USING (game_id)
ORDER BY gt.team_id, g.started_at DESC;

-- Event -> circuit (main VCT vs Game Changers) and region. Defined once; the app's team filters read it.
CREATE OR REPLACE TABLE ref_events AS
SELECT DISTINCT event,
    CASE WHEN event LIKE 'Game Changers%' THEN 'Game Changers' ELSE 'VCT' END AS circuit,
    CASE
        WHEN event LIKE 'VCT Americas%'               THEN 'Americas'
        WHEN event LIKE 'Game Changers NA %'          THEN 'North America'
        WHEN event LIKE 'Game Changers BR %'          THEN 'Brazil'
        WHEN event LIKE 'Game Changers LATAM %'       THEN 'LATAM'
        WHEN event LIKE 'Game Changers EMEA %'        THEN 'EMEA'
        WHEN event LIKE 'Game Changers JPN %'         THEN 'Japan'
        WHEN event LIKE 'Game Changers KR %'          THEN 'Korea'
        WHEN event LIKE 'Game Changers SEA %'         THEN 'Southeast Asia'
        WHEN event LIKE 'Game Changers Oceania%'      THEN 'Oceania'
        WHEN event LIKE 'Game Changers Pacific%'      THEN 'Pacific'
        ELSE 'International'                          -- Masters, GC Championship
    END AS region
FROM meta_series;

CREATE OR REPLACE TABLE ref_maps AS
SELECT map, count(DISTINCT series_id) AS n_series, count(*) AS n_rounds,
       count(DISTINCT series_id) >= 20 AS in_scope
FROM dim_rounds WHERE valid AND winner_team_id IS NOT NULL GROUP BY map;

CREATE OR REPLACE TABLE fct_team_rounds AS
SELECT rt.series_id, rt.game_id, rt.round_num, rt.team_id, rt.side, rt.won, r.map
FROM dim_round_teams rt
JOIN dim_rounds r USING (game_id, round_num)
JOIN ref_maps m ON m.map = r.map AND m.in_scope
WHERE r.valid AND r.winner_team_id IS NOT NULL;

CREATE OR REPLACE TABLE ref_ability_agent AS
SELECT ability, mode(agent) AS agent, count(*) AS casts
FROM fct_ability_casts WHERE ability IS NOT NULL AND agent IS NOT NULL GROUP BY ability;

-- team × round × agent fielded (usage denominators are rounds where the team HAD that agent)
CREATE OR REPLACE TABLE fct_team_round_agents AS
SELECT DISTINCT tr.team_id, tr.game_id, tr.round_num, tr.map, tr.side, tr.won, rp.agent
FROM fct_team_rounds tr
JOIN dim_round_players rp
  ON rp.game_id = tr.game_id AND rp.round_num = tr.round_num AND rp.team_id = tr.team_id
WHERE rp.agent IS NOT NULL;

-- Utility that is SET UP and then waits: most of it goes down before barriers drop, so the buy phase
-- counts for how often it is used. (Everything else cast in the buy phase is movement or practice.)
CREATE OR REPLACE TABLE ref_setup_abilities AS
SELECT unnest(['trapwire', 'cyber-cage', 'spycam', 'alarmbot', 'turret', 'nanoswarm', 'trademark',
               'shear', 'razorvine', 'sonic-sensor', 'toxic-screen', 'poison-cloud', 'gatecrash']) AS ability;

-- One row per team × round × ability × zone. Frequency counts live casts plus set-up casts in the buy
-- phase. Impact exists only for live casts (win probability starts when barriers drop).
CREATE OR REPLACE TABLE fct_round_ability AS
SELECT tr.team_id, tr.game_id, tr.round_num, tr.map, tr.side, c.ability, coalesce(z.zone, 'Unknown') AS zone,
       any_value(aa.agent) AS agent, count(*) AS casts,
       count(*) FILTER (WHERE c.phase = 'buy') AS setup_casts,
       count(i.impact) AS live_casts, avg(i.impact) AS impact, avg(i.delta10) AS delta10,
       min(c.round_time_s) AS first_cast_s,
       bool_or(tr.won) AS round_won
FROM fct_ability_casts c
JOIN fct_team_rounds tr ON tr.game_id = c.game_id AND tr.round_num = c.round_num AND tr.team_id = c.team_id
JOIN ref_ability_agent aa ON aa.ability = c.ability
LEFT JOIN fct_cast_zones z ON z.event_id = c.event_id
LEFT JOIN fct_cast_impact i ON i.event_id = c.event_id
WHERE i.event_id IS NOT NULL
   OR (c.phase = 'buy' AND c.ability IN (SELECT ability FROM ref_setup_abilities))
GROUP BY tr.team_id, tr.game_id, tr.round_num, tr.map, tr.side, c.ability, coalesce(z.zone, 'Unknown');

CREATE OR REPLACE TABLE mart_utility_impact AS
WITH ra AS (
    SELECT team_id, game_id, round_num, map, side, ability, zone, agent, casts, setup_casts, live_casts,
           impact, round_won, first_cast_s
    FROM fct_round_ability
    UNION ALL
    SELECT team_id, game_id, round_num, map, side, ability, 'ALL', any_value(agent),
           sum(casts), sum(setup_casts), sum(live_casts),
           sum(impact * live_casts) / nullif(sum(live_casts), 0), bool_or(round_won), min(first_cast_s)
    FROM fct_round_ability GROUP BY team_id, game_id, round_num, map, side, ability, agent
),
recent_games AS (   -- each team's last 3 games on the map
    SELECT team_id, map, game_id
    FROM (SELECT DISTINCT team_id, map, game_id FROM fct_team_rounds) JOIN dim_games g USING (game_id, map)
    QUALIFY row_number() OVER (PARTITION BY team_id, map ORDER BY g.started_at DESC) <= 3
),
played AS (   -- rounds the team fielded the agent that owns the ability
    SELECT p.team_id, p.map, p.side, p.agent, count(*) AS rounds_played, avg(won::INT) AS win_rate,
           count(DISTINCT p.game_id) AS games_played, bool_or(rg.game_id IS NOT NULL) AS agent_recent
    FROM fct_team_round_agents p
    LEFT JOIN recent_games rg ON rg.team_id = p.team_id AND rg.map = p.map AND rg.game_id = p.game_id
    GROUP BY ALL
),
lg AS (     -- league impact per cell, with its own standard error
    SELECT map, side, ability, zone, avg(impact) AS league_mean_impact,
           coalesce(var_samp(impact), 0) AS var_league, count(impact) AS league_rounds_with_cast,
           sqrt(coalesce(var_samp(impact), 0) / nullif(count(impact), 0)) AS league_se
    FROM ra GROUP BY ALL
),
agg AS (
    SELECT team_id, map, side, ability, zone, agent,
           count(*) AS rounds_with_cast, sum(casts) AS casts, count(impact) AS rounds_priced,
           sum(setup_casts) / sum(casts) AS setup_share,
           avg(impact) AS mean_impact, coalesce(var_samp(impact), 0) AS var_team,
           avg(round_won::INT) AS win_rate_with, count(DISTINCT game_id) AS games_used,
           median(first_cast_s) AS median_cast_s   -- seconds after barriers drop, first cast per round
    FROM ra GROUP BY ALL
),
cell AS (
    SELECT a.*, l.league_mean_impact, l.league_rounds_with_cast, l.league_se,
           p.rounds_played, p.win_rate, p.games_played, p.agent_recent,
           (zone = 'ALL') AS is_rollup,
           CASE WHEN a.rounds_priced > 0 THEN
               sqrt(((a.rounds_priced - 1) * a.var_team + 5 * l.var_league)
                    / (a.rounds_priced - 1 + 5) / a.rounds_priced) END AS se_impact,
           a.rounds_with_cast / p.rounds_played AS usage_rate
    FROM agg a
    JOIN lg l USING (map, side, ability, zone)
    JOIN played p USING (team_id, map, side, agent)
    WHERE a.rounds_with_cast <= p.rounds_played
),
lplayed AS (SELECT map, side, agent, sum(rounds_played) AS lg_n FROM played GROUP BY ALL),
lcast AS (SELECT map, side, agent, ability, zone, sum(rounds_with_cast) AS lg_k FROM agg GROUP BY ALL),
cell2 AS (
    SELECT c.*,   -- league rate = every OTHER team on this map and side, incl. those that never do it
           greatest(k.lg_k - c.rounds_with_cast, 0) / nullif(n.lg_n - c.rounds_played, 0) AS league_usage_rate
    FROM cell c
    JOIN lplayed n USING (map, side, agent) JOIN lcast k USING (map, side, agent, ability, zone)
),
tau AS (    -- method-of-moments between-team variance, per granularity level, well-sampled cells only
    SELECT is_rollup,
           greatest(var_samp(mean_impact - league_mean_impact) - avg(se_impact ^ 2), 1e-6) AS tau2_impact,
           greatest(var_samp(usage_rate - league_usage_rate)
                    - avg(league_usage_rate * (1 - league_usage_rate) / rounds_played), 1e-6) AS tau2_usage
    FROM cell2 WHERE rounds_with_cast >= 20 AND rounds_priced >= 20 AND rounds_played >= 40
    GROUP BY is_rollup
),
shrunk AS (
    SELECT c.*,
           t.tau2_impact / (t.tau2_impact + c.se_impact ^ 2) AS shrink_weight,
           c.league_mean_impact + t.tau2_impact / (t.tau2_impact + c.se_impact ^ 2)
               * (c.mean_impact - c.league_mean_impact) AS impact_shrunk,
           sqrt(t.tau2_impact * c.se_impact ^ 2 / (t.tau2_impact + c.se_impact ^ 2)
                + c.league_se ^ 2) AS se_shrunk,
           -- usage: shrink toward league with binomial noise
           c.league_usage_rate * (1 - c.league_usage_rate) / c.rounds_played AS usage_noise_var,
           t.tau2_usage
    FROM cell2 c JOIN tau t USING (is_rollup)
),
final AS (
    SELECT s.*,
           s.league_usage_rate + s.tau2_usage / (s.tau2_usage + s.usage_noise_var)
               * (s.usage_rate - s.league_usage_rate) AS usage_shrunk,
           (s.usage_rate - s.league_usage_rate) / sqrt(s.usage_noise_var + 1e-9) AS usage_z
    FROM shrunk s
)
SELECT f.team_id, t.team_name, f.map, f.side, f.ability, f.agent, f.zone,
       f.rounds_played, f.rounds_with_cast, f.casts, f.rounds_priced, f.setup_share, f.median_cast_s,
       f.usage_rate, habit_forecast(f.rounds_with_cast, f.rounds_played, f.league_usage_rate) AS forecast,
       f.league_usage_rate, f.usage_z, f.games_played, f.games_used, f.agent_recent,
       f.league_mean_impact AS league_impact, f.league_se AS league_impact_se,
       f.league_rounds_with_cast,
       f.mean_impact AS raw_impact, f.se_impact AS raw_se,
       f.impact_shrunk AS impact, f.se_shrunk AS impact_se, f.shrink_weight,
       f.impact_shrunk - 1.96 * f.se_shrunk AS impact_ci_lo,
       f.impact_shrunk + 1.96 * f.se_shrunk AS impact_ci_hi,
       f.win_rate_with,
       CASE WHEN f.rounds_played > f.rounds_with_cast
            THEN (f.win_rate * f.rounds_played - f.win_rate_with * f.rounds_with_cast)
                 / (f.rounds_played - f.rounds_with_cast) END AS win_rate_without,
       CASE WHEN f.rounds_played >= 20 THEN 'solid' WHEN f.rounds_played >= 8 THEN 'maybe' ELSE 'too_few' END
           AS usage_confidence,
       habit_label(habit_forecast(f.rounds_with_cast, f.rounds_played, f.league_usage_rate),
                   f.league_usage_rate, f.games_played, f.games_used, f.agent_recent)
           AS usage_edge_confidence,
       CASE WHEN f.league_rounds_with_cast >= 200 AND abs(f.league_mean_impact) > 1.96 * f.league_se THEN 'solid'
            WHEN f.league_rounds_with_cast >= 50 THEN 'maybe' ELSE 'too_few' END AS league_impact_confidence,
       CASE WHEN f.rounds_priced >= 20 AND (f.impact_shrunk - 1.96 * f.se_shrunk > 0
                                               OR f.impact_shrunk + 1.96 * f.se_shrunk < 0) THEN 'solid'
            WHEN f.rounds_priced >= 10 THEN 'maybe' ELSE 'too_few' END AS impact_confidence
FROM final f
LEFT JOIN dim_teams t USING (team_id);

CREATE OR REPLACE TABLE ref_shrinkage AS
SELECT is_rollup,
       greatest(var_samp(raw_impact - league_impact) - avg(raw_se ^ 2), 1e-6) AS tau2_impact,
       var_samp(raw_impact - league_impact) AS var_obs_impact, avg(raw_se ^ 2) AS var_noise_impact,
       var_samp(usage_rate - league_usage_rate) AS var_obs_usage,
       avg(league_usage_rate * (1 - league_usage_rate) / rounds_played) AS var_noise_usage,
       count(*) AS n_cells
FROM (SELECT *, zone = 'ALL' AS is_rollup FROM mart_utility_impact)
WHERE rounds_with_cast >= 20 AND rounds_priced >= 20 AND rounds_played >= 40
GROUP BY is_rollup;

-- Team circuit + home region: majority of rounds, ignoring international events for region.
CREATE OR REPLACE TABLE dim_team_context AS
WITH tr AS (
    SELECT t.team_id, e.circuit, e.region, e.event, count(*) AS rounds
    FROM fct_team_rounds t
    JOIN meta_series ms ON ms.series_id = t.series_id
    JOIN ref_events e ON e.event = ms.event
    GROUP BY ALL
)
SELECT team_id,
       arg_max(circuit, rounds) AS circuit,
       coalesce(arg_max(region, rounds) FILTER (WHERE region <> 'International'), 'International') AS region,
       list(DISTINCT event ORDER BY event) AS events
FROM tr
GROUP BY team_id;
