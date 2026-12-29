"""Make data/airports.json from OurAirports' open data (public domain).

    git clone --depth 1 https://github.com/davidmegginson/ourairports-data
    python3 scripts/build_airports.py ourairports-data
"""

import csv
import json
import re
import sys
from pathlib import Path

HOME = {"GB", "IE", "IM", "JE", "GG"}
WEST, EAST, SOUTH, NORTH = -11.5, 3.0, 49.0, 61.5
# Names people use, where the official one is long or unfamiliar.
SHORT = {
    "EGLL": "Heathrow", "EGKK": "Gatwick", "EGSS": "Stansted", "EGGW": "Luton", "EGLC": "London City", "EGMC": "Southend",
    "EGNX": "East Midlands", "EGCN": "Doncaster Sheffield", "EGNT": "Newcastle", "EGNV": "Teesside", "EGHQ": "Newquay",
    "EGPD": "Aberdeen", "EGPE": "Inverness", "EGPF": "Glasgow", "EGPH": "Edinburgh", "EGPK": "Prestwick", "EGPA": "Kirkwall",
    "EGPB": "Sumburgh", "EGAA": "Belfast International", "EGAC": "Belfast City", "EGAE": "Derry", "EGNM": "Leeds Bradford",
    "EGGP": "Liverpool", "EGVN": "RAF Brize Norton", "EGNS": "Isle of Man", "EGJJ": "Jersey", "EGJB": "Guernsey", "EGJA": "Alderney",
    "EIDW": "Dublin", "EINN": "Shannon", "EICK": "Cork", "EIKN": "Knock", "EGPO": "Stornoway", "EGTE": "Exeter", "EGSH": "Norwich",
    "EGLF": "Farnborough", "EGKB": "Biggin Hill", "EGBB": "Birmingham", "EGCC": "Manchester", "EGGD": "Bristol", "EGFF": "Cardiff",
    "EGHI": "Southampton", "EGHH": "Bournemouth", "EGPN": "Dundee", "EGNJ": "Humberside", "EGTK": "Oxford", "EGQL": "Leuchars",
}


def rows(folder: Path, name: str):
    with (folder / name).open(encoding="utf-8", newline="") as f:
        yield from csv.DictReader(f)


def main(folder: Path) -> None:
    keep = {}
    for a in rows(folder, "airports.csv"):
        lat, lon = float(a["latitude_deg"]), float(a["longitude_deg"])
        if a["iso_country"] not in HOME or not (WEST <= lon <= EAST and SOUTH <= lat <= NORTH):
            continue
        scheduled = a["scheduled_service"] == "yes"
        if a["type"] not in {"large_airport", "medium_airport"} and not (scheduled and a["type"] == "small_airport"):
            continue
        code = a["icao_code"] or a["ident"]
        if not re.fullmatch(r"E[GI][A-Z]{2}", code):
            continue
        name = SHORT.get(code) or re.sub(r"\s+(International\s+)?(Airport|Aerodrome|Airfield)\b.*$", "", a["name"])
        keep[a["ident"]] = {
            "icao": code, "iata": a["iata_code"] or None, "name": name, "lon": round(lon, 4), "lat": round(lat, 4),
            "ft": int(a["elevation_ft"] or 0), "big": a["type"] == "large_airport", "airline": scheduled, "runways": [],
        }
    for r in rows(folder, "runways.csv"):
        ends = [r[k] for k in ("le_longitude_deg", "le_latitude_deg", "he_longitude_deg", "he_latitude_deg")]
        if r["airport_ident"] in keep and r["closed"] != "1" and all(ends):
            keep[r["airport_ident"]]["runways"].append([round(float(x), 5) for x in ends])
    out = sorted(keep.values(), key=lambda a: a["icao"])
    path = Path(__file__).parent.parent / "data" / "airports.json"
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(out)} airports, {sum(len(a['runways']) for a in out)} runways")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
