// Data access for the static aggregate files in /data (written by export/run.py).
// Only aggregates live here: team × map × side × ability × zone or coarser.

export type Side = "attacker" | "defender";
export type Conf = "solid" | "maybe" | "too_few";

export interface IndexTeamMap {
  map: string; rounds: number; attack_rounds: number; defense_rounds: number; win_rate: number;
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
  usage_rate: number; league_usage_rate: number; usage_z: number;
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
  effect: "helps" | "hurts" | "none" | "unknown";
  size: "slightly" | "clearly" | "strongly" | null;
  per_rounds: number | null;
}
export interface Insight {
  habit: string; matters: string; action: string;
  frequency: string; worth: Worth; confidence: Conf; badge: string;
  map: string; side: Side; ability: string; agent: string; zone: string;
  evidence: {
    rounds_with_cast: number; rounds_played: number; casts: number;
    usage_rate: number; league_usage_rate: number; usage_z: number;
    league_impact: number | null; league_impact_ci: [number, number] | null;
    league_rounds_with_cast: number; median_cast_s: number | null; movement: boolean;
  };
}
export interface TeamMap {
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
export const secs = (x: number | null) => (x === null ? "–" : `${Math.round(x)} s`);
export const pct = (x: number) => `${Math.round(x * 100)}%`;
/** Kept for tests/methodology only; the UI speaks in rounds, not percentage points. */
export const pp = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)} pp`;
export const sideWord = (s: Side) => (s === "attacker" ? "attack" : "defense");
export const CONF_TEXT: Record<Conf, string> = { solid: "Sure", maybe: "Fairly sure", too_few: "Too few rounds" };
export const CONF_BADGE: Record<Conf, string> = { solid: "🟢", maybe: "🟡", too_few: "🔴" };
export const CONF_HELP =
  "How sure we are, not how often it happens. 🟢 enough rounds, and both the habit and its effect are clearly real. " +
  "🟡 probably real, but the evidence is thin. 🔴 too few rounds to say.";
export const FROM_HELP = "Where they stand when they use it. The data records every cast, not where it lands.";

// ---- worth: mirror of export/insights.py worth() (parity-tested) ----
export const NO_EFFECT = 0.01;
export function worth(li: number | null, se: number | null): Worth {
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
  if (w.effect === "none") return "No real effect";
  if (w.effect === "unknown") return "Not enough data";
  const goodForCaster = w.effect === "helps";
  const whom = (who === "them") === goodForCaster ? "them" : "you";
  const size = w.size === "slightly" ? "Slightly good" : w.size === "clearly" ? "Good" : "Very good";
  return `${size} for ${whom}`;
}
export function worthLong(w: Worth): string {
  if (w.per_rounds === null) return w.effect === "none"
    ? "League-wide it does not change who wins the round (effect under 1 round in 100, or not clearly different from zero)."
    : "Too few league rounds with this cast from here to say.";
  return w.effect === "helps"
    ? `League-wide, about 1 extra round won for every ${w.per_rounds} rounds it is used.`
    : `League-wide, about 1 round lost for every ${w.per_rounds} rounds it is used.`;
}

const CONF_RANK: Record<Conf, number> = { too_few: 0, maybe: 1, solid: 2 };
/** Mirror of export/insights.py claim_confidence(): the habit AND the worth claim. */
export function claimConfidence(edge: Conf, w: Worth, leagueConf: Conf | null, leagueRounds: number): Conf {
  let wc: Conf;
  if (w.effect === "helps" || w.effect === "hurts") wc = leagueConf ?? "too_few";
  else if (w.effect === "none") wc = leagueRounds >= 200 ? "solid" : leagueRounds >= 50 ? "maybe" : "too_few";
  else wc = "too_few";
  return CONF_RANK[edge] <= CONF_RANK[wc] ? edge : wc;
}
