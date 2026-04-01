from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_PATH = WORKSPACE_ROOT / "data" / "raw" / "toronto" / "toronto-test-neighborhoods.geojson"

NEIGHBORHOODS = [
    {
        "id": "liberty-village",
        "bbox": (43.6345, -79.4255, 43.6425, -79.4140),
    },
    {
        "id": "king-west",
        "bbox": (43.6415, -79.4075, 43.6495, -79.3925),
    },
    {
        "id": "annex",
        "bbox": (43.6650, -79.4145, 43.6755, -79.3965),
    },
    {
        "id": "yonge-eglinton",
        "bbox": (43.7000, -79.4060, 43.7120, -79.3890),
    },
]


def build_query() -> str:
    query_parts = ["[out:json][timeout:30];("]

    for neighborhood in NEIGHBORHOODS:
        south, west, north, east = neighborhood["bbox"]
        query_parts.append(f"way[building]({south},{west},{north},{east});")

    query_parts.append(");out geom;")
    return "".join(query_parts)


def convert_to_geojson(elements: list[dict]) -> dict:
    seen_ids: set[str] = set()
    features: list[dict] = []

    for element in elements:
        if element.get("type") != "way":
            continue

        feature_id = str(element.get("id"))

        if feature_id in seen_ids:
            continue

        geometry = element.get("geometry") or []

        if len(geometry) < 4:
            continue

        coordinates = [[point["lon"], point["lat"]] for point in geometry]

        if coordinates[0] != coordinates[-1]:
            coordinates.append(coordinates[0])

        seen_ids.add(feature_id)
        features.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [coordinates],
                },
                "properties": {
                    "id": feature_id,
                    **(element.get("tags") or {}),
                },
            }
        )

    return {
        "type": "FeatureCollection",
        "features": features,
    }


def main() -> None:
    query = build_query()
    request_url = "https://overpass-api.de/api/interpreter?data=" + quote(query, safe="")

    with urlopen(request_url, timeout=120) as response:
        payload = json.loads(response.read().decode("utf-8"))

    geojson = convert_to_geojson(payload.get("elements", []))
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(geojson, indent=2), encoding="utf-8")

    print("Toronto neighborhood test fetch complete.")
    print(f"Neighborhoods fetched: {len(NEIGHBORHOODS)}")
    print(f"Building features written: {len(geojson['features'])}")
    print(f"Output file path: {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
