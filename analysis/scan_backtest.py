"""Does a team's usual scan direction repeat? Judged on later games only.

For every game, the main direction of each scan habit comes from the team's EARLIER games (8+ rounds, 2+ games).
We count how many scans in the next game are within 15 degrees of it, against how often OTHER teams aim that way
from the same spot. usage: python -m analysis.scan_backtest
"""
import collections

import duckdb
import numpy as np

from pipeline.config import DB_PATH

W = 15


def near(a, b):
    return np.abs((np.asarray(a) - b + 540) % 360 - 180) <= W


def main():
    con = duckdb.connect(str(DB_PATH), read_only=True)
    rows = con.execute("""SELECT s.ability, s.map, s.side, s.zone, s.team_id, s.game_id, s.aim, g.started_at
        FROM fct_scan_aim s JOIN dim_games g ON g.game_id = s.game_id ORDER BY g.started_at, s.game_id""").fetchall()
    spot = collections.defaultdict(list)
    for ab, mp, side, zone, team, game, aim, _ in rows:
        spot[(ab, mp, side, zone)].append((team, game, aim))
    out = collections.defaultdict(list)
    for (ab, *_), rs in spot.items():
        teams = np.array([r[0] for r in rs])
        aims = np.array([r[2] for r in rs])
        for t in set(teams):
            other = aims[teams != t]
            games = collections.OrderedDict()
            for tm, g, a in rs:
                if tm == t:
                    games.setdefault(g, []).append(a)
            seen, n_games = [], 0
            for now in games.values():
                if len(seen) >= 8 and n_games >= 2 and len(other) >= 20:
                    past = np.array(seen)
                    hits = [near(past, a).sum() for a in past]
                    main_aim, share = past[int(np.argmax(hits))], max(hits) / len(past)
                    base = near(other, main_aim).mean()
                    said = (max(hits) + 8 * base) / (len(past) + 8)
                    out[(ab, "60%+" if said >= .6 else "40-60%" if said >= .4 else "under 40%")].append(
                        (len(now), near(now, main_aim).sum(), said * len(now), base * len(now), t))
                seen += now
                n_games += 1
    print("skill        said        tests teams scans   said happened others")
    for k in sorted(out):
        v = out[k]
        n = sum(x[0] for x in v)
        print(f"{k[0]:12} {k[1]:10} {len(v):6} {len({x[4] for x in v}):5} {n:5}   " + "  ".join(f"{sum(x[i] for x in v) / n:6.0%}" for i in (2, 1, 3)))


if __name__ == "__main__":
    main()
