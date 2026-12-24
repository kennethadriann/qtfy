// Agent portraits, ability icons and card colours. The only place that knows where art comes from:
// swap AGENTS_URL (or loadAgents) for cached files later. If the request fails the board falls back to initials.
import { useEffect, useState } from "react";
import { label } from "../data";

export const AGENTS_URL = "https://valorant-api.com/v1/agents?isPlayableCharacter=true";

export interface AgentArt { name: string; portrait: string | null; gradient: string; abilities: Map<string, string> }
export type AgentBook = Map<string, AgentArt>;

interface ApiAgent {
  displayName: string;
  displayIcon?: string | null;
  backgroundGradientColors?: string[] | null;
  abilities?: { displayName: string; displayIcon?: string | null }[] | null;
}

/** Lower-case letters and digits only, so "KAY/O" and "kayo", "Sky Smoke" and "sky-smoke" meet. */
export const artSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export const FALLBACK_GRADIENT = "linear-gradient(160deg,#7890b0,#405070)";

function gradientOf(c: string[] | null | undefined): string {
  if (!c?.length) return FALLBACK_GRADIENT;
  return `linear-gradient(160deg,#${c[0].slice(0, 6)},#${(c[1] ?? c[0]).slice(0, 6)})`;
}

export function parseAgents(json: unknown): AgentBook {
  const book: AgentBook = new Map();
  const data = (json as { data?: ApiAgent[] } | null)?.data;
  if (!Array.isArray(data)) return book;
  for (const a of data) {
    if (!a?.displayName) continue;
    const abilities = new Map<string, string>();
    for (const b of a.abilities ?? []) if (b?.displayName && b.displayIcon) abilities.set(artSlug(b.displayName), b.displayIcon);
    book.set(artSlug(a.displayName), {
      name: a.displayName, portrait: a.displayIcon ?? null, gradient: gradientOf(a.backgroundGradientColors), abilities,
    });
  }
  return book;
}

let pending: Promise<AgentBook> | null = null;
/** One request per session. Resolves to an empty book on any failure. */
export function loadAgents(fetcher: typeof fetch = fetch): Promise<AgentBook> {
  pending ??= fetcher(AGENTS_URL)
    .then((r) => (r.ok ? r.json() : null))
    .then(parseAgents, () => new Map());
  return pending;
}

export function useAgents(): AgentBook {
  const [book, setBook] = useState<AgentBook>(() => new Map());
  useEffect(() => {
    let live = true;
    loadAgents().then((b) => { if (live) setBook(b); }, () => undefined);
    return () => { live = false; };
  }, []);
  return book;
}

/** Up to two initials for an agent slug, used when there is no portrait. */
export function initials(agent: string): string {
  const words = label(agent).split(/[\s/]+/).filter(Boolean);
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  return label(agent).slice(0, 2).toUpperCase();
}

export interface Face { portrait: string | null; ability: string | null; gradient: string; initials: string }
export function faceOf(book: AgentBook, agent: string, ability?: string): Face {
  const a = book.get(artSlug(agent));
  return {
    portrait: a?.portrait ?? null,
    ability: (ability && a?.abilities.get(artSlug(ability))) || null,
    gradient: a?.gradient ?? FALLBACK_GRADIENT,
    initials: initials(agent),
  };
}
