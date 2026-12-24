"""Correct the cached callout points for maps where valorant-api gives area CORNERS, not centres.

On Pearl and Sunset the published points sit on the corner of each area (many are off the floor),
so "nearest callout" named the wrong place. The points below were placed by hand on the minimap,
as (u, v) fractions of the image, and are converted to game coordinates with the map's own transform.
Idempotent: it always writes the same absolute values. Uses no GRID data.

    python scripts/fix_callouts.py
"""
import json
import pathlib

INDEX = pathlib.Path(__file__).resolve().parent.parent / "assets" / "maps" / "maps_index.json"
PX = 900  # the points were read off a 900 px render of the minimap

CENTRES = {
    "sunset": {
        ("B", "Boba"): (155, 262), ("B", "Site"): (150, 385), ("B", "Market"): (265, 435),
        ("B", "Main"): (130, 565), ("B", "Lobby"): (340, 675), ("Mid", "Bottom"): (365, 560),
        ("Mid", "Tiles"): (525, 555), ("Mid", "Courtyard"): (440, 430), ("Mid", "Top"): (380, 285),
        ("A", "Lobby"): (650, 565), ("A", "Main"): (645, 455), ("A", "Elbow"): (815, 445),
        ("A", "Site"): (738, 335), ("A", "Link"): (655, 275), ("A", "Alley"): (735, 240),
        ("Defender Side", "Spawn"): (450, 90), ("Attacker Side", "Spawn"): (485, 830),
    },
    "pearl": {
        ("B", "Hall"): (155, 262), ("B", "Screen"): (85, 350), ("B", "Site"): (168, 360),
        ("B", "Main"): (80, 560), ("B", "Ramp"): (240, 680), ("B", "Club"): (270, 745),
        ("B", "Tunnel"): (300, 310), ("B", "Tower"): (257, 310), ("B", "Link"): (330, 460),
        ("Mid", "Shops"): (365, 640), ("Mid", "Plaza"): (460, 560), ("Mid", "Top"): (550, 650),
        ("Mid", "Doors"): (495, 505), ("Mid", "Connector"): (600, 400),
        ("A", "Art"): (605, 475), ("A", "Restaurant"): (665, 610), ("A", "Main"): (775, 360),
        ("A", "Link"): (675, 320), ("A", "Site"): (765, 285), ("A", "Dugout"): (822, 260),
        ("A", "Secret"): (770, 165), ("A", "Flowers"): (650, 150),
        ("Defender Side", "Water"): (525, 270), ("Defender Side", "Records"): (410, 225),
        ("Defender Side", "Spawn"): (515, 90), ("Attacker Side", "Spawn"): (480, 800),
    },
}


def apply(maps: list[dict]) -> list[dict]:
    for m in maps:
        fixes = CENTRES.get(m["slug"])
        if not fixes:
            continue
        names = {(c["super"], c["region"]) for c in m["callouts"]}
        if names != set(fixes):
            raise ValueError(f"{m['slug']}: callouts changed upstream: {names ^ set(fixes)}")
        for c in m["callouts"]:
            u, v = (p / PX for p in fixes[(c["super"], c["region"])])
            # inverse of u = y*xMultiplier + xScalarToAdd, v = x*yMultiplier + yScalarToAdd
            c["y"] = round((u - m["xScalarToAdd"]) / m["xMultiplier"], 1)
            c["x"] = round((v - m["yScalarToAdd"]) / m["yMultiplier"], 1)
    return maps


if __name__ == "__main__":
    INDEX.write_text(json.dumps(apply(json.loads(INDEX.read_text())), indent=1, ensure_ascii=False) + "\n")
    print(f"callouts corrected for {', '.join(CENTRES)}")
