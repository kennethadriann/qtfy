import { type PlantArea, type TrapArea, type Who, pct } from "../data";
import { TRAP_FOOTNOTE, lightestNote, plantText, trapCount, trapRows } from "./plan";

interface Props {
  traps: TrapArea[];
  /** Our own team's plants per site on this map; null when not scouting or not available. */
  plants: PlantArea[] | null;
  team: string;
  who: Who;
  className: string;
}

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

/** Trap rate per site on defense against the league rate, with the lightest site called out. */
export function TrapMap({ traps, plants, team, who, className }: Props) {
  const rows = trapRows(traps, plants);
  const note = lightestNote(traps, team, who);
  return (
    <section className={`qb-t qb-traps ${className}`} aria-labelledby="qb-trap-h">
      <h2 id="qb-trap-h">Where {who === "them" ? "their" : "your"} traps go</h2>
      <p>Defense rounds with a trap on each site. The black line is other teams.</p>
      <ul className="qb-traprows">
        {rows.map((r) => (
          <li key={r.area} data-area={r.area}>
            <span className="qb-site" aria-hidden="true">{r.area}</span>
            <div className="qb-trapmid">
              <div className="qb-trapbar" role="img"
                   aria-label={`${r.area} site: trapped in ${pct(r.rate)} of defense rounds, other teams ${pct(r.league_rate)}`}>
                <i style={{ width: `${clamp01(r.rate) * 100}%` }} />
                <u style={{ left: `${clamp01(r.league_rate) * 100}%` }} />
              </div>
              <small>{trapCount(r)}</small>
              {r.plants !== null && <small className="qb-plants">{plantText(r.plants)}</small>}
            </div>
            <div className="qb-trapnum">
              <b>{pct(r.rate)}</b>
              {r.lightest && <span className="qb-light">Lightest</span>}
            </div>
            {r.lightest && note && <p className="qb-trapnote">{note}</p>}
          </li>
        ))}
      </ul>
      <p className="qb-fn">{TRAP_FOOTNOTE}</p>
    </section>
  );
}
