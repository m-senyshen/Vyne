from __future__ import annotations

import json
import math
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
RAW_OUTPUT_PATH = WORKSPACE_ROOT / "data" / "toronto-neighborhood-buildings-overpass.json"
GEOJSON_OUTPUT_PATH = WORKSPACE_ROOT / "data" / "toronto-neighborhood-buildings.json"

# A small downtown Toronto bbox around the current demo property so the MVP stays fast.
OVERPASS_QUERY = """
[out:json][timeout:20];
(
  way[building](43.6523,-79.3862,43.6551,-79.3818);
);
out geom;
""".strip()


def polygon_centroid(coordinates: list[list[float]]) -> tuple[float, float]:
    ring = coordinates[:-1] if coordinates and coordinates[0] == coordinates[-1] else coordinates

    if len(ring) < 3:
        longitude = sum(point[0] for point in ring) / len(ring)
        latitude = sum(point[1] for point in ring) / len(ring)
        return longitude, latitude

    signed_area = 0.0
    centroid_x = 0.0
    centroid_y = 0.0

    for index, point in enumerate(ring):
        next_point = ring[(index + 1) % len(ring)]
        cross = point[0] * next_point[1] - next_point[0] * point[1]
        signed_area += cross
        centroid_x += (point[0] + next_point[0]) * cross
        centroid_y += (point[1] + next_point[1]) * cross

    if math.isclose(signed_area, 0):
        longitude = sum(point[0] for point in ring) / len(ring)
        latitude = sum(point[1] for point in ring) / len(ring)
        return longitude, latitude

    signed_area *= 0.5
    centroid_x /= 6 * signed_area
    centroid_y /= 6 * signed_area
    return centroid_x, centroid_y


def parse_height_meters(tags: dict[str, str]) -> float:
    for key in ("height", "building:height", "heightMeters"):
        raw_value = tags.get(key)

        if not raw_value:
            continue

        normalized = raw_value.lower().replace("m", "").strip()

        try:
            return max(3.0, float(normalized))
        except ValueError:
            continue

    levels = tags.get("building:levels") or tags.get("levels")

    if levels:
        try:
            return max(3.0, float(levels) * 3.2)
        except ValueError:
            pass

    return 12.0


def build_geojson(elements: list[dict]) -> dict:
    features = []

    for element in elements:
        if element.get("type") != "way":
            continue

        geometry = element.get("geometry") or []

        if len(geometry) < 4:
            continue

        ring = [[point["lon"], point["lat"]] for point in geometry]

        if ring[0] != ring[-1]:
            ring.append(ring[0])

        longitude, latitude = polygon_centroid(ring)
        tags = element.get("tags") or {}
        feature_id = str(element.get("id", f"way-{len(features) + 1}"))

        features.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [ring],
                },
                "properties": {
                    "id": feature_id,
                    "heightMeters": parse_height_meters(tags),
                    "centerLongitude": longitude,
                    "centerLatitude": latitude,
                    "source": "OpenStreetMap / Overpass",
                },
            }
        )

    return {
        "type": "FeatureCollection",
        "features": features,
    }


def main() -> None:
    request_url = "https://overpass-api.de/api/interpreter?data=" + quote(OVERPASS_QUERY, safe="")

    with urlopen(request_url, timeout=120) as response:
        raw_payload = response.read()

    RAW_OUTPUT_PATH.write_bytes(raw_payload)
    parsed = json.loads(raw_payload)
    geojson = build_geojson(parsed["elements"])
    GEOJSON_OUTPUT_PATH.write_text(json.dumps(geojson, indent=2), encoding="utf-8")

    print(f"Wrote {len(geojson['features'])} features to {GEOJSON_OUTPUT_PATH}")


if __name__ == "__main__":
    main()
