import { type CSSProperties, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { type Who, label, minimapUrl, pct } from "../data";
import { type AgentBook, faceOf } from "./agents";
import { AgentFace } from "./AgentFace";
import { type Item, type Pos, type SiteLetter, layoutGroups, needsLeader, paintSites, quietLabels, tileSize, toneOf } from "./model";

interface Props {
  map: string;
  pos: Pos;
  items: Item[];
  sel: number;
  who: Who;
  book: AgentBook;
  onSelect: (i: number) => void;
}

const SITE_RES = 512;

/** Bomb-site overlay painted from the minimap's yellow areas. Empty if the image cannot be read. */
function useSites(map: string, pos: Pos): { src: string; letters: SiteLetter[] } | null {
  const [sites, setSites] = useState<{ map: string; src: string; letters: SiteLetter[] } | null>(null);
  useEffect(() => {
    let live = true;
    const im = new Image();
    im.src = minimapUrl(map);
    im.decode().then(() => {
      if (!live) return;
      const cv = document.createElement("canvas");
      cv.width = cv.height = SITE_RES;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(im, 0, 0, SITE_RES, SITE_RES);
      const d = ctx.getImageData(0, 0, SITE_RES, SITE_RES);
      const letters = paintSites(d.data, SITE_RES, pos);
      ctx.putImageData(d, 0, 0);
      setSites({ map, src: cv.toDataURL(), letters });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [map, pos]);
  return sites && sites.map === map ? sites : null;
}

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") {
      addEventListener("resize", measure);
      return () => removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function MapTile({ map, pos, items, sel, who, book, onSelect }: Props) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const sites = useSites(map, pos);
  const groups = useMemo(() => (W ? layoutGroups(items, pos, sel, W) : []), [items, pos, sel, W]);
  const quiet = useMemo(() => (W ? quietLabels(pos, groups, W) : []), [pos, groups, W]);
  const t = tileSize(W);
  return (
    <div className="qb-stage">
      <div className="qb-map" ref={ref} role="group" aria-label={`${label(map)} minimap with habit markers`}
           style={{ "--m": `url(${minimapUrl(map)})` } as CSSProperties}>
        <div className="qb-metal" />
        {sites && <img className="qb-sites" src={sites.src} alt="" />}
        {sites?.letters.map((s) => (
          <div key={s.letter} className="qb-letter" style={{ left: `${s.u * 100}%`, top: `${s.v * 100}%` }} aria-hidden="true">{s.letter}</div>
        ))}
        {quiet.map((q) => (
          <div key={q.name} className="qb-quiet" style={{ left: `${q.u * 100}%`, top: `${q.v * 100}%` }} aria-hidden="true">{q.name}</div>
        ))}
        {W > 0 && (
          <svg className="qb-lead" viewBox={`0 0 ${W} ${W}`} aria-hidden="true">
            {groups.filter((b) => needsLeader(b, groups)).map((b) => (
              <g key={b.zone}>
                <path d={`M${b.x} ${b.y}L${b.ax} ${b.ay}`} stroke="#121514" strokeWidth="2" />
                <circle cx={b.ax} cy={b.ay} r="5" fill="#121514" stroke="#fff" strokeWidth="2" />
              </g>
            ))}
          </svg>
        )}
        {groups.map((b) => (
          <div key={b.zone} className={`qb-grp${b.items.includes(sel) ? " has-on" : ""}`}
               style={{ left: `${(b.x / W) * 100}%`, top: `${(b.y / W) * 100}%`, "--t": `${t}px` } as CSSProperties}>
            <div className="qb-tiles">
              {b.items.map((i) => {
                const it = items[i], c = it.cell;
                return (
                  <button key={it.key} type="button" data-tone={toneOf(it.w, who)}
                          className={`qb-tile${i === sel ? " on" : ""}`} aria-pressed={i === sel}
                          style={{ "--g": faceOf(book, c.agent).gradient } as CSSProperties}
                          aria-label={`${label(c.agent)} ${label(c.ability)}, ${c.zone}, ${pct(c.usage_rate)} of rounds`}
                          title={label(c.ability)} onClick={() => onSelect(i)}>
                    <AgentFace face={faceOf(book, c.agent, c.ability)} className="qb-tile-face" />
                    <b>{pct(c.usage_rate)}</b>
                  </button>
                );
              })}
            </div>
            <span>{b.zone}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
