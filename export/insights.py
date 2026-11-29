"""Insight text for the app. Pure functions over aggregate mart rows; no DB access."""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

CONF = {"solid": "🟢", "maybe": "🟡", "too_few": "🔴"}

_SPECIAL_LABELS = {"kayo": "KAY/O", "kay/o": "KAY/O"}

# Abilities that move the caster. The data has where they start, not where they end up,
# so their sentences say "starts ... from" and never imply a destination.
MOVEMENT_ABILITIES = {
    "shrouded-step", "from-the-shadows", "tailwind", "updraft", "blast-pack", "gatecrash",
    "rendezvous", "high-gear", "light-speed", "dimensional-drift",
}

MIN_INSIGHT_ROUNDS_WITH_CAST = 8


def label(slug: str | None) -> str:
    """'dark-cover' -> 'Dark Cover'; 'kayo' -> 'KAY/O'."""
    if not slug:
        return ""
    key = str(slug).strip().lower()
    if key in _SPECIAL_LABELS:
        return _SPECIAL_LABELS[key]
    return " ".join(w[:1].upper() + w[1:].lower() for w in key.replace("_", "-").split("-") if w)


def _dec(x: float) -> Decimal:
    return Decimal(repr(float(x)))


def pct(x: float | None) -> int | None:
    """Probability -> integer percent, rounded half-up (0.125 -> 13)."""
    if x is None:
        return None
    return int((_dec(x) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def pp(x: float | None) -> str | None:
    """Probability delta -> signed percentage points with one decimal (0.014 -> '+1.4 pp')."""
    if x is None:
        return None
    v = (_dec(x) * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    if v == 0:
        return "+0.0 pp"
    return f"{'+' if v > 0 else '-'}{abs(v)} pp"


def _side_word(side: str) -> str:
    return "attack" if side == "attacker" else "defense"


def when(seconds: float | None) -> str:
    """Median first-cast time -> plain timing phrase."""
    if seconds is None:
        return ""
    s = max(0, int(round(seconds)))
    if s <= 5:
        return "right as barriers drop"
    return f"about {s} s into the round"


def usage_insight(cell: dict, team_name: str) -> dict:
    ability, agent, zone, side = cell["ability"], cell["agent"], cell["zone"], cell["side"]
    rwc, rp = cell["rounds_with_cast"], cell["rounds_played"]
    ab_l, ag_l = label(ability), label(agent)
    moves = ability in MOVEMENT_ABILITIES
    verb = "starts" if moves else "uses"
    text = (f"{team_name} {ag_l} {verb} {ab_l} from {zone} in {rwc}/{rp} {_side_word(side)} rounds "
            f"({pct(cell['usage_rate'])}%), vs {pct(cell['league_usage_rate'])}% for other {ag_l} players.")
    li, se = cell.get("league_impact"), cell.get("league_impact_se")
    if cell.get("league_impact_confidence") == "solid" and li is not None:
        text += f" League-wide, that cast is worth {pp(li)} of round win probability."
    t = when(cell.get("median_cast_s"))
    t_clause = f", usually {t}" if t else ""
    if moves:
        advice = (f"Expect {ag_l} to move out of {zone}{t_clause}. "
                  f"Where they end up is not in the data.")
    elif side == "defender":
        # "from", not "at": the zone is where it was cast; lineups land elsewhere
        advice = f"Expect {ab_l} from {zone}{t_clause}."
    else:
        advice = f"Expect {ab_l} from {zone}{t_clause}; plan to play around it."
    ci = None if li is None or se is None else [li - 1.96 * se, li + 1.96 * se]
    conf = cell.get("usage_edge_confidence")
    return {
        "text": text,
        "advice": advice,
        "confidence": conf,
        "badge": CONF.get(conf, CONF["too_few"]),
        "evidence": {
            "rounds_with_cast": rwc,
            "rounds_played": rp,
            "casts": cell.get("casts"),
            "usage_rate": cell.get("usage_rate"),
            "league_usage_rate": cell.get("league_usage_rate"),
            "usage_z": cell.get("usage_z"),
            "league_impact": li,
            "league_impact_ci": ci,
            "league_rounds_with_cast": cell.get("league_rounds_with_cast"),
            "median_cast_s": cell.get("median_cast_s"),
            "movement": moves,
        },
        "map": cell.get("map"),
        "side": side,
        "ability": ability,
        "agent": agent,
        "zone": zone,
    }


def _score(cell: dict) -> float:
    return cell["usage_z"] * (1.5 if cell.get("league_impact_confidence") == "solid" else 1.0)


def top_insights(cells: list[dict], team_name: str, map: str, n: int = 3) -> list[dict]:
    """Strongest 'this team over-uses X from Y' tells for one map, at most one per (ability, side)."""
    cands = [
        c for c in cells
        if c.get("map", map) == map
        and c["zone"] != "ALL"
        and c.get("usage_edge_confidence") == "solid"
        and c["usage_rate"] > c["league_usage_rate"]
        and c["rounds_with_cast"] >= MIN_INSIGHT_ROUNDS_WITH_CAST
    ]
    cands.sort(key=lambda c: (-_score(c), c["ability"], c["zone"], c["side"]))
    seen: set[tuple[str, str]] = set()
    out: list[dict] = []
    for c in cands:
        key = (c["ability"], c["side"])
        if key in seen:
            continue
        seen.add(key)
        ins = usage_insight({**c, "map": map}, team_name)
        out.append(ins)
        if len(out) >= n:
            break
    return out
