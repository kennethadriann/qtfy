// Data access for the static aggregate files in /data (written by export/run.py).
// Only aggregates live here: team × map × side × ability × zone or coarser.

export type Side = "attacker" | "defender";
export type Conf = "solid" | "maybe" | "too_few";

export interface IndexTeamMap {
  map: string; rounds: number; attack_rounds: number; defense_rounds: number; win_rate: number;
  /** Headline habits per side. 0 means the view opens without any. */
  headlines: Record<Side, number>;
}
export type Circuit = "VCT" | "Game Changers";
export interface IndexTeam {
  team_id: string; team_name: string; rounds: number; maps: IndexTeamMap[];
  circuit: Circuit; region: string; events: string[];
}
export interface Index {
  generated_at: string;
  evidence: { series: number; games: number; rounds: number };
  maps: { map: string; n_series: number; n_rounds: number }[];
  abilities: Record<string, string>;
  teams: IndexTeam[];
  /** Landing view chosen by the export: an opponent whose best card has a real league-wide effect. */
  featured: { team_id: string; map: string; side: Side } | null;
}

export interface Cell {
  ability: string; agent: string; zone: string;
  rounds_played: number; rounds_with_cast: number; casts: number; median_cast_s: number | null;
  /** Share of casts placed before barriers drop. */
  setup_share: number;
  /** Rate we expect next time (calibrated on earlier games only). */
  usage_rate: number; forecast: number; league_usage_rate: number; usage_z: number;
  /** False when the agent was not fielded in the team's last 3 games on this map. */
  agent_recent: boolean;
  /** Rounds where it came before first blood, and how many of those first bloods the team got. */
  opening_rounds?: number | null; opening_won?: number | null;
  impact: number | null; impact_ci_lo: number | null; impact_ci_hi: number | null;
  win_rate_with: number | null; win_rate_without: number | null;
  usage_confidence: Conf; usage_edge_confidence: Conf; impact_confidence: Conf;
}
export interface LeagueCell {
  ability: string; agent: string; zone: string;
  league_impact: number | null; league_impact_se: number | null;
  league_rounds_with_cast: number; league_usage_rate: number; league_impact_confidence: Conf;
}
export type Who = "them" | "self";
export interface Worth {
  effect: "helps" | "hurts" | "none" | "unknown" | "setup";
  size: "slightly" | "clearly" | "strongly" | null;
  per_rounds: number | null;
}
export interface Insight {
  habit: string; matters: string; action: string;
  frequency: string; worth: Worth; confidence: Conf;
  map: string; side: Side; ability: string; agent: string; zone: string;
  evidence: {
    rounds_with_cast: number; rounds_played: number; casts: number;
    usage_rate: number; league_usage_rate: number; usage_z: number;
    league_impact: number | null; league_impact_ci: [number, number] | null;
    league_rounds_with_cast: number; median_cast_s: number | null; movement: boolean;
  };
}
export interface Form {
  /** Agents fielded in the last `recent_games` games on this map, with how many of those games each played. */
  lineup: { agent: string; games: number }[];
  recent_games: number;
  /** The same five in every one of those games. */
  settled: boolean;
  season: number;
  /** Last game on this map was more than 6 months before the export. */
  stale: boolean;
  /** Agents once played here but not in those games. */
  dropped: string[];
}
export interface TrapArea { area: string; games: number; rounds: number; rounds_with_trap: number; rate: number; league_rate: number }
export interface PlantArea { area: string; plants: number }
/** How often a site holds 3 or more defenders 10 seconds after barriers drop, and what gives it away. */
export interface StackSite { area: string; stacked: number; rate: number; league_rate: number; avg: number }
export interface StackTell { agent: string; ability: string; zone: string; area: string; stacked: number; rounds: number; usual: number; forecast: number }
export interface Stacks { rounds: number; games: number; sites: StackSite[]; tells: StackTell[] }
/** Where they scan from and the way they usually aim. Where it lands and who it shows are not in the data. */
export interface Scan {
  agent: string; ability: string; zone: string; toward: string | null;
  /** Main direction in game degrees (0 = +x). k of n scans were within 15 degrees of it; others: other teams' share. */
  deg: number; k: number; n: number; others: number;
  rounds_with_cast: number; rounds_played: number; median_cast_s: number | null; setup_share: number;
}
export interface TeamMap {
  scans?: Record<Side, Scan[]>;
  stacks?: Stacks;
  form?: Form; traps?: TrapArea[]; plants?: PlantArea[];
  rounds: number; attack_rounds: number; defense_rounds: number;
  sides: Record<Side, Cell[]>; insights: Record<Side, Record<Who, Insight[]>>;
}
export interface Team { team_id: string; team_name: string; maps: Record<string, TeamMap> }

export interface Callout { region: string; super: string; x: number; y: number }
export interface MapMeta {
  slug: string; name: string;
  xMultiplier: number; yMultiplier: number; xScalarToAdd: number; yScalarToAdd: number;
  callouts: Callout[];
}

const BASE = `${import.meta.env.BASE_URL}data`;
const cache = new Map<string, Promise<unknown>>();

function get<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    cache.set(path, fetch(`${BASE}/${path}`).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${path} (${r.status}). Run "make export" and reload.`);
      return r.json();
    }));
  }
  return cache.get(path) as Promise<T>;
}

type Columnar = { cols: string[]; rows: unknown[][] };
const decode = <T,>(b: Columnar): T[] =>
  b.rows.map((r) => Object.fromEntries(b.cols.map((c, i) => [c, r[i]])) as T);

export interface ModelScores { log_loss: number; brier: number; roc_auc: number | null; ece: number; n_rows: number; n_series: number }
export interface Metrics {
  n_rows: number; n_series: number; n_rounds: number;
  holdout: { baseline: ModelScores; main: ModelScores };
  calibration_main: { bin: number; mean_pred: number | null; mean_obs: number | null; n: number }[];
}
export interface Scorecard {
  briefs: number;
  labels: Partial<Record<Conf, { tested: number; right: number; not_tested: number }>>;
  bins: { bin: number; n: number; said: number; happened: number }[];
}
export type Outcome = "right" | "wrong" | "not_tested";
export interface BriefCall {
  side: Side; agent: string; ability: string; zone: string; text: string;
  forecast: number; league: number; prior_rounds: number; prior_with: number;
  confidence: Conf;
  actual: number | null; rounds: number; rounds_with: number; outcome: Outcome;
}
export interface Brief {
  id: number; us: string; opponent: string; team_id: string; event: string; played: string; map: string;
  /** [us, them] */
  score: [number, number]; prior_games: number; calls: BriefCall[];
}
export interface WatchRound {
  opponent: string; played: string; round: number; score: [number, number]; clock: string; into_map: string;
  before: number; after: number;
  /** [theirs before, enemies before, theirs after, enemies after] */
  alive: [number, number, number, number];
  swing: number; won: boolean;
}
export type Watch = Record<string, Record<string, Partial<Record<Side, { habit: string; rounds: WatchRound[] }>>>>;

/** Skills that different agents use within 5 seconds of each other. Parts: agent, ability, zone, seconds after the first. */
export interface Combo {
  parts: [string, string, string, number][]; rounds: number; of: number; games: number; league: number;
  /** Usual start, in seconds after barriers drop. */
  first: number;
}
/** The rounds behind each habit, per map (written by export/local_rounds.py, which documents the shape). */
export interface HabitRoundsSide {
  combos?: Combo[];
  agents: Record<string, Record<number, number[]>>;
  /** "ability|zone" -> [game index, round, first cast in seconds after barriers drop, after plant,
   *  next kill (1 theirs, -1 the opponent's, 0 none), its time, was it first blood, plant time] */
  habits: Record<string, [number, number, number, boolean, 1 | -1 | 0, number | null, boolean, number | null][]>;
}
export type HabitRounds = Record<string, Record<Side, HabitRoundsSide> & {
  games: { opponent: string; played: string; score: [number, number] }[];
  /** game index -> [round, score for, score against, won, seconds from map start to barriers down] */
  rounds: Record<number, [number, number | null, number | null, boolean, number][]>;
}>;

/** Per-match files exist only on the machine that holds the data (dev server). Elsewhere: null. */
async function getLocal<T>(name: string): Promise<T | null> {
  if (!import.meta.env.DEV) return null;
  return get<T>(`local/${name}.json`).catch(() => null);
}
export const loadBriefs = () => getLocal<Brief[]>("briefs");
/** The rounds behind one team's habits. Local only, like the other per-match files. */
export const loadRounds = (teamId: string) => getLocal<HabitRounds>(`rounds/${teamId}`);
export const loadWatch = () => getLocal<Watch>("watch");
export const loadScorecard = () => get<Scorecard>("scorecard.json");
export const loadIndex = () => get<Index>("index.json");
export const loadMetrics = () => get<Metrics>("winprob_metrics.json");
export const loadMaps = () => get<MapMeta[]>("maps.json");
export const loadLeague = (map: string) => get<Record<Side, LeagueCell[]>>(`league/${map}.json`);
export async function loadTeam(id: string): Promise<Team> {
  const raw = await get<{ team_id: string; team_name: string;
    maps: Record<string, Omit<TeamMap, "sides"> & { sides: Record<Side, Columnar> }> }>(`teams/${id}.json`);
  const maps: Record<string, TeamMap> = {};
  for (const [m, v] of Object.entries(raw.maps)) {
    maps[m] = { ...v,
      sides: { attacker: decode<Cell>(v.sides.attacker), defender: decode<Cell>(v.sides.defender) } };
  }
  return { team_id: raw.team_id, team_name: raw.team_name, maps };
}
export const minimapUrl = (map: string) => `${BASE}/minimaps/${map}.png`;

/** Zone label exactly as models/40_zones.sql builds it. */
export function zoneLabel(c: Callout): string {
  if (c.super === "Attacker Side") return `Attacker ${c.region}`;
  if (c.super === "Defender Side") return `Defender ${c.region}`;
  return `${c.super} ${c.region}`;
}

/** Game coords -> minimap unit square (valorant-api transform; axes swap). */
export function toMap(m: MapMeta, x: number, y: number): [number, number] {
  return [y * m.xMultiplier + m.xScalarToAdd, x * m.yMultiplier + m.yScalarToAdd];
}

export function label(slug: string): string {
  if (slug === "kayo" || slug === "kay/o") return "KAY/O";
  return slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
/** Median first-cast time, seconds after barriers drop. */
export const secs = (x: number | null) => (x === null ? "–" : x < 0 ? "before barriers" : `${Math.round(x)} s`);
export const pct = (x: number) => `${Math.round(x * 100)}%`;
/** Kept for tests/methodology only; the UI speaks in rounds, not percentage points. */
export const pp = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)} pp`;
export const sideWord = (s: Side) => (s === "attacker" ? "attack" : "defense");
export const CONF_TEXT: Record<Conf, string> = { solid: "Sure", maybe: "Fairly sure", too_few: "Don't lean on it" };
export const CONF_HELP =
  "How likely the habit is to show up again, tested on past matches using earlier games only. " +
  "'Sure' calls beat a generic scouting report about 3 times in 4, 'Fairly sure' calls about 6 times in 10.";
export const FROM_HELP = "Where they stand when they use it. The data records every cast, not where it lands.";

// ---- worth: mirror of export/insights.py worth() (parity-tested) ----
export const NO_EFFECT = 0.01;
export const SETUP_AT = 0.5;
export function worth(li: number | null, se: number | null, setupShare = 0): Worth {
  if (setupShare >= SETUP_AT) return { effect: "setup", size: null, per_rounds: null };
  if (li === null || se === null || li === undefined || se === undefined) return { effect: "unknown", size: null, per_rounds: null };
  if (Math.abs(li) < NO_EFFECT || Math.abs(li) <= 1.96 * se) return { effect: "none", size: null, per_rounds: null };
  const a = Math.abs(li);
  return {
    effect: li > 0 ? "helps" : "hurts",
    size: a < 0.025 ? "slightly" : a < 0.05 ? "clearly" : "strongly",
    per_rounds: Math.max(2, Math.round(1 / a)),
  };
}
/** Short table label from the VIEWER's side. A cast that helps the caster is good for "them" when
 *  scouting an opponent, and good for "you" when self-scouting. */
export function worthShort(w: Worth, who: Who): string {
  if (w.effect === "setup") return "Set before the round";
  if (w.effect === "none") return "No real effect";
  if (w.effect === "unknown") return "Not enough data";
  const goodForCaster = w.effect === "helps";
  const whom = (who === "them") === goodForCaster ? "them" : "you";
  const size = w.size === "slightly" ? "Slightly good" : w.size === "clearly" ? "Good" : "Very good";
  return `${size} for ${whom}`;
}
export function worthLong(w: Worth): string {
  if (w.effect === "setup") return "It is placed before barriers drop, so its value cannot be measured round by round.";
  if (w.per_rounds === null) return w.effect === "none"
    ? "Across all teams it does not change who wins the round (effect under 1 round in 100, or not clearly different from zero)."
    : "Too few rounds across all teams with this cast from here to say.";
  return w.effect === "helps"
    ? `Across all teams, about 1 extra round won for every ${w.per_rounds} rounds it is used.`
    : `Across all teams, about 1 round lost for every ${w.per_rounds} rounds it is used.`;
}

const CONF_RANK: Record<Conf, number> = { too_few: 0, maybe: 1, solid: 2 };
/** Mirror of export/insights.py claim_confidence(): the habit AND the worth claim. */
export function claimConfidence(edge: Conf, w: Worth, leagueConf: Conf | null, leagueRounds: number): Conf {
  if (w.effect === "setup") return edge;
  let wc: Conf;
  if (w.effect === "helps" || w.effect === "hurts") wc = leagueConf ?? "too_few";
  else if (w.effect === "none") wc = leagueRounds >= 200 ? "solid" : leagueRounds >= 50 ? "maybe" : "too_few";
  else wc = "too_few";
  return CONF_RANK[edge] <= CONF_RANK[wc] ? edge : wc;
}
