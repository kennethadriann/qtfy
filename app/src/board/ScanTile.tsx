import type { CSSProperties } from "react";
import { type MapMeta, type Scan, type Who, minimapUrl } from "../data";
import { type AgentBook, faceOf } from "./agents";
import { AgentFace } from "./AgentFace";
import { type Pos } from "./model";
import { SCAN_NOTE, scanAim, scanArrow, scanCount, scanLead, scanTitle, scanWhen } from "./scans";

interface Props { scans: Scan[]; meta: MapMeta; pos: Pos; who: Who; book: AgentBook; className: string }

/** Badge radius and spacing, in viewBox units (0 to 100). */
const R = 3.4, GAP = 7.6;
/** Arrow head length and half width, in viewBox units. */
const HEAD = 4, HALF = 2.6;

interface Drawn { n: number; x1: number; y1: number; x2: number; y2: number; bx: number; by: number }

/** Arrows in viewBox units, numbered from 1. Badges that start at the same zone are spread sideways so each number reads. */
function drawArrows(scans: Scan[], meta: MapMeta, pos: Pos): Drawn[] {
  const out: (Drawn & { zone: string })[] = [];
  scans.forEach((s, i) => {
    const a = scanArrow(s, meta, pos);
    if (!a) return;
    const [x1, y1, x2, y2] = [a.x1 * 100, a.y1 * 100, a.x2 * 100, a.y2 * 100];
    out.push({ n: i + 1, zone: s.zone, x1, y1, x2, y2, bx: x1, by: y1 });
  });
  const byZone = new Map<string, typeof out>();
  for (const d of out) byZone.set(d.zone, [...(byZone.get(d.zone) ?? []), d]);
  for (const group of byZone.values()) {
    group.forEach((d, j) => { d.bx += (j - (group.length - 1) / 2) * GAP; });
  }
  return out.map(({ n, x1, y1, x2, y2, bx, by }) => ({ n, x1, y1, x2, y2, bx, by }));
}

/** The arrow line stops at the base of its head; the head is a triangle at the tip. */
function head(d: Drawn): { base: [number, number]; points: string } {
  const dx = d.x2 - d.x1, dy = d.y2 - d.y1, m = Math.hypot(dx, dy) || 1;
  const ux = dx / m, uy = dy / m;
  const bx = d.x2 - ux * HEAD, by = d.y2 - uy * HEAD;
  const f = (x: number) => +x.toFixed(2);
  return {
    base: [f(bx), f(by)],
    points: `${f(d.x2)},${f(d.y2)} ${f(bx - uy * HALF)},${f(by + ux * HALF)} ${f(bx + uy * HALF)},${f(by - ux * HALF)}`,
  };
}

/** Where they scan from and the way they usually aim, on a small map with a numbered list beside it. */
export function ScanTile({ scans, meta, pos, who, book, className }: Props) {
  const arrows = drawArrows(scans, meta, pos);
  return (
    <section className={`qb-t qb-scans ${className}`} aria-labelledby="qb-scans-h">
      <h2 id="qb-scans-h">{who === "self" ? "Your" : "Their"} usual scans</h2>
      <p>{scanLead(who)}</p>
      <div className="qb-scanbody">
        <div className="qb-map qb-scanmap" style={{ "--m": `url(${minimapUrl(meta.slug)})` } as CSSProperties}>
          <div className="qb-metal" />
          <svg className="qb-scansvg" viewBox="0 0 100 100" role="img"
               aria-label={`${arrows.length} ${arrows.length === 1 ? "scan" : "scans"} shown on the ${meta.name} minimap`}>
            {["A", "B", "C"].map((l) => {
              const p = pos.get(`${l} Site`);
              return p && <text key={l} className="qb-scansite" x={p[0] * 100 + (scans.some((s) => s.zone === `${l} Site`) ? GAP : 0)} y={p[1] * 100}>{l}</text>;
            })}
            {arrows.map((d) => {
              const h = head(d);
              return (
                <g key={d.n} className="qb-arw">
                  <line className="qb-arw-out" x1={d.x1} y1={d.y1} x2={h.base[0]} y2={h.base[1]} />
                  <line className="qb-arw-ink" x1={d.x1} y1={d.y1} x2={h.base[0]} y2={h.base[1]} />
                  <polygon className="qb-arw-head" points={h.points} />
                </g>
              );
            })}
            {arrows.map((d) => (
              <g key={d.n} className="qb-scanbadge">
                <circle cx={d.bx} cy={d.by} r={R} />
                <text x={d.bx} y={d.by}>{d.n}</text>
              </g>
            ))}
          </svg>
        </div>
        <ol className="qb-scanlist">
          {scans.map((s, i) => {
            const when = scanWhen(s);
            return (
              <li key={`${s.agent}|${s.ability}|${s.zone}|${s.deg}`}>
                <span className="qb-scannum" aria-hidden="true">{i + 1}</span>
                <AgentFace face={faceOf(book, s.agent, s.ability)} />
                <div>
                  <strong>{scanTitle(s)}</strong>
                  <p>{scanCount(s)}</p>
                  <p>{scanAim(s)}</p>
                  {when !== null && <p>{when}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="qb-fn">{SCAN_NOTE}</p>
    </section>
  );
}
