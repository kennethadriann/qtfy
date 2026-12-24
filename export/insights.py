"""Insight text for the app. Pure functions over aggregate mart rows; no DB access.

Every card answers three things, in coach language:
  1. the habit: what they do, from where, how often (frequency word + "x of y rounds"),
  2. does it matter: what that cast is worth league-wide, in rounds, or "no real effect",
  3. the action, which depends on both.
Single-team impact is too noisy to claim (docs/METHODOLOGY.md), so "worth" is always the
league-wide effect of that ability from that spot on that side.

Cards are written for two viewers: scouting an opponent ("them" / "you") and self-scouting
(the team reading about itself). Thresholds below are the only place these words are defined;
app/src/data.ts mirrors `worth()` for the table and is parity-tested.
"""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

CONF_ORDER = {"too_few": 0, "maybe": 1, "solid": 2}

_SPECIAL_LABELS = {"kayo": "KAY/O", "kay/o": "KAY/O"}

# Abilities that move the caster. The data has where they start, not where they end up,
# so their sentences say "starts ... from" and never imply a destination.
MOVEMENT_ABILITIES = {
    "shrouded-step", "from-the-shadows", "tailwind", "updraft", "blast-pack", "gatecrash",
    "rendezvous", "high-gear", "light-speed", "dimensional-drift",
}

MIN_INSIGHT_ROUNDS_WITH_CAST = 8
NO_EFFECT_PP = 0.01          # |worth| below 1 pp -> "no real effect"
SLIGHT, CLEAR = 0.025, 0.05  # magnitude words
EXPECT_AT = 0.50             # never say "expect" when we forecast it below 50% of rounds
SETUP_AT = 0.50              # most casts go down before barriers drop -> a set-up, not a priced cast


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
    """Probability delta -> signed percentage points (kept for the methodology page, not the UI)."""
    if x is None:
        return None
    v = (_dec(x) * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    if v == 0:
        return "+0.0 pp"
    return f"{'+' if v > 0 else '-'}{abs(v)} pp"


def _side_word(side: str) -> str:
    return "attack" if side == "attacker" else "defense"


def is_spawn(zone: str) -> bool:
    """Spawn-side areas (callout super regions 'Attacker Side' / 'Defender Side': spawns, Pearl's
    Defender Water/Records, ...). Casts from there are round-start buffs or lineups: noise for scouting."""
    return zone.startswith(("Attacker ", "Defender "))


def frequency_word(rate: float) -> str:
    """How OFTEN, in words. >=60% almost always, 35-60% often, 15-35% sometimes, else occasionally."""
    if rate >= 0.60:
        return "almost always"
    if rate >= 0.35:
        return "often"
    if rate >= 0.15:
        return "sometimes"
    return "occasionally"


def when(seconds: float | None) -> str:
    """Median first-cast time -> plain timing phrase."""
    if seconds is None:
        return ""
    if seconds < 0:
        return "before barriers drop"
    s = max(0, int(round(seconds)))
    if s <= 5:
        return "right as barriers drop"
    return f"about {s} s into the round"


def worth(li: float | None, se: float | None, setup_share: float | None = 0) -> dict:
    """League-wide worth of a cast, in coach words, from the CASTER's side.

    Returns {effect: 'helps'|'hurts'|'none'|'unknown'|'setup', size: 'slightly'|'clearly'|'strongly'|None,
             per_rounds: N (about 1 round swung per N rounds it is used) or None}.
    'none' when |worth| < 1 pp or the 95% interval crosses zero. 'setup' when it is mostly placed before
    barriers drop: win probability starts at the barrier drop, so a trap's value cannot be priced this way.
    """
    if (setup_share or 0) >= SETUP_AT:
        return {"effect": "setup", "size": None, "per_rounds": None}
    if li is None or se is None:
        return {"effect": "unknown", "size": None, "per_rounds": None}
    if abs(li) < NO_EFFECT_PP or abs(li) <= 1.96 * se:
        return {"effect": "none", "size": None, "per_rounds": None}
    size = "slightly" if abs(li) < SLIGHT else "clearly" if abs(li) < CLEAR else "strongly"
    return {"effect": "helps" if li > 0 else "hurts", "size": size,
            "per_rounds": max(2, int(1 / abs(li) + 0.5))}  # half-up, same as JS Math.round


def cell_worth(cell: dict) -> dict:
    return worth(cell.get("league_impact"), cell.get("league_impact_se"), cell.get("setup_share"))


def worth_text(w: dict, who: str) -> str:
    """'slightly helps them (about 1 extra round won for every 40 rounds they use it)'."""
    if w["effect"] == "none":
        return "makes no real difference to who wins the round"
    if w["effect"] == "setup":
        return "is set before the round starts, so its value can't be measured round by round"
    if w["effect"] == "unknown":
        return "has too little league data to say whether it matters"
    pronoun = "them" if who == "them" else "you"
    subj = "they" if who == "them" else "you"
    if w["effect"] == "helps":
        return (f"{w['size']} helps {pronoun} (about 1 extra round won for every "
                f"{w['per_rounds']} rounds {subj} use it)")
    return (f"{w['size']} hurts {pronoun} (about 1 round lost for every "
            f"{w['per_rounds']} rounds {subj} use it)")


def claim_confidence(cell: dict, w: dict) -> str:
    """How SURE we are about the whole card: the habit AND the worth claim (sample size + significance)."""
    edge = cell.get("usage_edge_confidence") or "too_few"
    if w["effect"] == "setup":   # the card claims only the habit
        return edge
    n = cell.get("league_rounds_with_cast") or 0
    if w["effect"] in ("helps", "hurts"):
        worth_conf = cell.get("league_impact_confidence") or "too_few"
    elif w["effect"] == "none":
        worth_conf = "solid" if n >= 200 else "maybe" if n >= 50 else "too_few"
    else:
        worth_conf = "too_few"
    return min(edge, worth_conf, key=lambda c: CONF_ORDER[c])


def _action(cell: dict, w: dict, who: str) -> str:
    ability, agent, zone = label(cell["ability"]), label(cell["agent"]), cell["zone"]
    rate = cell.get("forecast", cell["usage_rate"])
    t = when(cell.get("median_cast_s"))
    t_clause = f" {t}" if t else ""
    moves = cell["ability"] in MOVEMENT_ABILITIES
    thing = f"{agent} leaving {zone}" if moves else f"{ability} from {zone}"
    if who == "self":
        if w["effect"] == "helps":
            return f"It works, but it is readable: vary when or where you use {ability} so opponents can't key on it."
        if w["effect"] == "hurts":
            return f"Predictable and it costs rounds across all teams: rethink {ability} from {zone}."
        if w["effect"] == "setup":
            return (f"Opponents can plan around this: move {ability} away from {zone} in some rounds." if rate >= 0.35
                    else f"Opponents may notice this one. Mix in a second spot for {ability}.")
        return f"Predictable without winning you rounds: {ability} may do more somewhere else."
    if w["effect"] == "hurts":
        return "No need to play around it; this tends to cost them."
    if w["effect"] == "setup":
        # a set-up is placed, not a way to move, so it is always "from" the spot (Gatecrash, Rendezvous)
        placed = f"{ability} from {zone}"
        if cell["side"] == "attacker":  # they attack, so the reader is defending
            return (f"Expect {placed} to be in place when the round starts. Plan your defense around it." if rate >= EXPECT_AT
                    else f"Look for {placed} early. It hints at where they start.")
        if rate >= EXPECT_AT:
            return f"Expect {placed} to be in place when the round starts. Plan your attack around it."
        return f"Look for {placed} before you commit."
    if w["effect"] in ("none", "unknown"):
        return f"It doesn't swing rounds by itself. Use it to read where {agent} is."
    if rate >= EXPECT_AT:
        return f"Expect {thing}{t_clause}, and plan how you'll deny it."
    if rate >= 0.15:
        return f"Watch for {thing}{t_clause}; it pays off for them when it comes."
    return f"Rare, but worth a check{t_clause}: {thing} pays off for them when it comes."


def usage_insight(cell: dict, team_name: str, who: str = "them") -> dict:
    """One card. who='them' when scouting an opponent, 'self' when the team reads about itself."""
    ability, agent, zone, side = cell["ability"], cell["agent"], cell["zone"], cell["side"]
    rwc, rp = cell["rounds_with_cast"], cell["rounds_played"]
    ab_l, ag_l = label(ability), label(agent)
    moves = ability in MOVEMENT_ABILITIES
    freq = frequency_word(cell["usage_rate"])
    verb = "starts" if moves else "uses"
    more = " (more than other teams do)" if freq == "occasionally" else ""
    subject = f"{team_name} {ag_l}" if who == "them" else f"Your {ag_l}"
    habit = (f"{subject} {freq} {verb} {ab_l} from {zone}{more}: {rwc} of the {rp} "
             f"{_side_word(side)} rounds {'they' if who == 'them' else 'you'} played {ag_l} "
             f"({pct(cell['usage_rate'])}%), vs {pct(cell['league_usage_rate'])}% for other {ag_l} players.")
    if moves:
        habit += " Where they end up is not in the data."
    w = cell_worth(cell)
    matters = f"This {worth_text(w, who)}." if w["effect"] == "setup" else f"League-wide, this {worth_text(w, 'them' if who == 'them' else 'you')}."
    conf = claim_confidence(cell, w)
    li, se = cell.get("league_impact"), cell.get("league_impact_se")
    return {
        "habit": habit,
        "matters": matters,
        "action": _action(cell, w, who),
        "frequency": freq,
        "worth": w,
        "confidence": conf,
        "evidence": {
            "rounds_with_cast": rwc,
            "rounds_played": rp,
            "casts": cell.get("casts"),
            "usage_rate": cell.get("usage_rate"),
            "forecast": cell.get("forecast"),
            "league_usage_rate": cell.get("league_usage_rate"),
            "usage_z": cell.get("usage_z"),
            "league_impact": li,
            "league_impact_ci": None if li is None or se is None else [li - 1.96 * se, li + 1.96 * se],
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


def score(cell: dict) -> float:
    """Rank = habit strength × does-it-matter × how sure. A real effect outranks a bigger habit
    that does nothing; with no real effect the habit still counts, at a quarter weight."""
    w = cell_worth(cell)
    matters = 0.75 if w["effect"] == "setup" else min(abs(cell["league_impact"]) / 0.03, 1.0) if w["effect"] in ("helps", "hurts") else 0.0
    sure = {"solid": 1.0, "maybe": 0.6, "too_few": 0.2}[claim_confidence(cell, w)]
    return max(cell["usage_z"], 0.0) * (0.25 + matters) * sure


def top_insights(cells: list[dict], team_name: str, map: str, side: str, n: int = 3,
                 who: str = "them") -> list[dict]:
    """Best cards for one map and side; at most one per ability. Spawn casts are excluded (noise)."""
    cands = [
        c for c in cells
        if c.get("map", map) == map
        and c["side"] == side
        and c["zone"] != "ALL"
        and not is_spawn(c["zone"])
        and c.get("usage_edge_confidence") in ("solid", "maybe")
        and c["usage_rate"] > c["league_usage_rate"]
        and c["rounds_with_cast"] >= MIN_INSIGHT_ROUNDS_WITH_CAST
    ]
    cands.sort(key=lambda c: (-score(c), c["ability"], c["zone"]))
    seen: set[str] = set()
    out: list[dict] = []
    for c in cands:
        if c["ability"] in seen:
            continue
        seen.add(c["ability"])
        out.append(usage_insight({**c, "map": map}, team_name, who))
        if len(out) >= n:
            break
    return out
