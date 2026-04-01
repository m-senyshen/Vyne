import argparse
import json
import math
import os
import shutil
import subprocess
import tempfile
from pathlib import Path


def parse_float(value):
    try:
        numeric = float(value)
        return numeric if math.isfinite(numeric) else None
    except (TypeError, ValueError):
        return None


def close_ring_if_needed(ring):
    if not ring:
        return ring

    if ring[0] == ring[-1]:
        return ring

    return [*ring, ring[0]]


def normalize_ring(raw_ring):
    ring = []

    for point in raw_ring or []:
      if not isinstance(point, list) or len(point) < 2:
        continue
      longitude = parse_float(point[0])
      latitude = parse_float(point[1])
      if longitude is None or latitude is None:
        continue
      ring.append([longitude, latitude])

    ring = close_ring_if_needed(ring)
    return ring if len(ring) >= 4 else None


def polygon_area(ring):
    if not ring or len(ring) < 4:
        return 0

    total = 0
    for index in range(len(ring) - 1):
        x1, y1 = ring[index]
        x2, y2 = ring[index + 1]
        total += x1 * y2 - x2 * y1

    return abs(total) / 2


def normalize_geometry(raw_geometry):
    if not isinstance(raw_geometry, dict):
        return None

    geometry_type = raw_geometry.get("type")
    coordinates = raw_geometry.get("coordinates")

    if geometry_type == "Polygon" and isinstance(coordinates, list):
        outer_ring = normalize_ring(coordinates[0] if coordinates else [])
        if outer_ring:
            return {"type": "Polygon", "coordinates": [outer_ring]}
        return None

    if geometry_type == "MultiPolygon" and isinstance(coordinates, list):
        largest_ring = None
        largest_area = 0

        for polygon in coordinates:
            if not isinstance(polygon, list):
                continue
            outer_ring = normalize_ring(polygon[0] if polygon else [])
            area = polygon_area(outer_ring)
            if outer_ring and area > largest_area:
                largest_ring = outer_ring
                largest_area = area

        if largest_ring:
            return {"type": "Polygon", "coordinates": [largest_ring]}

    return None


def get_center(geometry):
    ring = geometry["coordinates"][0]
    longitude = sum(point[0] for point in ring) / len(ring)
    latitude = sum(point[1] for point in ring) / len(ring)
    return {"longitude": longitude, "latitude": latitude}


def coalesce_numeric(properties, keys):
    for key in keys:
        value = parse_float(properties.get(key))
        if value is not None:
            return value, key
    return None, None


def normalize_feature(feature, height_stats):
    properties = feature.get("properties") or {}
    geometry = normalize_geometry(feature.get("geometry"))

    if geometry is None:
        return None, "invalid_geometry"

    height_meters, height_key = coalesce_numeric(
        properties,
        ["height", "HEIGHT", "height_m", "height_meters"]
    )
    base_meters, _ = coalesce_numeric(properties, ["min_height", "base_height", "base_meters"])

    if height_meters is None:
        floors, _ = coalesce_numeric(properties, ["num_floors", "numFloors", "building:levels"])
        if floors is not None:
            height_meters = floors * 3.2
            height_stats["derivedFloorCount"] += 1
        else:
            height_stats["skippedMissingHeightCount"] += 1
            return None, "missing_height"
    else:
        height_stats["explicitHeightCount"] += 1

    if height_meters <= 0:
        height_stats["skippedMissingHeightCount"] += 1
        return None, "non_positive_height"

    building_id = properties.get("id") or feature.get("id") or properties.get("sources")
    if isinstance(building_id, list):
        building_id = json.dumps(building_id, separators=(",", ":"))

    return {
        "id": str(building_id or f"overture-{height_stats['generatedIdCount']}"),
        "heightMeters": height_meters,
        "baseMeters": max(base_meters or 0, 0),
        "geometry": geometry,
        "center": get_center(geometry),
        "sourceName": "overture-buildings",
        "sourceType": "overture-bbox-query",
        "numFloors": properties.get("num_floors") or properties.get("numFloors") or properties.get("building:levels"),
    }, None


def main():
    parser = argparse.ArgumentParser(
        description="Query Overture Buildings for a bbox and normalize the result for Vyne."
    )
    parser.add_argument("--west", type=float, required=True)
    parser.add_argument("--south", type=float, required=True)
    parser.add_argument("--east", type=float, required=True)
    parser.add_argument("--north", type=float, required=True)
    args = parser.parse_args()

    cli_path = shutil.which("overturemaps")
    if not cli_path:
        raise RuntimeError(
            "The `overturemaps` CLI is not available in PATH. Install it with `pip install overturemaps`."
        )

    temp_root = Path(tempfile.gettempdir()) / "vyne-overture"
    temp_root.mkdir(parents=True, exist_ok=True)
    temp_dir = tempfile.mkdtemp(prefix="overture-query-", dir=temp_root)

    try:
        output_path = Path(temp_dir) / "overture-buildings.geojson"
        command = [
            cli_path,
            "download",
            f"--bbox={args.west},{args.south},{args.east},{args.north}",
            "-f",
            "geojson",
            "--type=building",
            "-o",
            str(output_path)
        ]
        completed = subprocess.run(
            command,
            capture_output=True,
            text=True,
            env={
                **os.environ,
                "PYTHONIOENCODING": "utf-8",
                "PYTHONUTF8": "1",
            },
        )

        if completed.returncode != 0:
            error = completed.stderr.strip() or completed.stdout.strip() or "Unknown Overture query failure."
            raise RuntimeError(
                "Overture Buildings query failed. Make sure the overturemaps CLI is installed "
                "and the runtime host has network access. "
                f"Details: {error}"
            )

        payload = json.loads(output_path.read_text(encoding="utf-8"))
        if payload.get("type") != "FeatureCollection":
            raise RuntimeError("Overture query did not return a valid GeoJSON FeatureCollection.")

        height_stats = {
            "explicitHeightCount": 0,
            "derivedFloorCount": 0,
            "skippedMissingHeightCount": 0,
            "generatedIdCount": 0
        }
        skip_reasons = {}
        normalized_buildings = []

        for feature in payload.get("features", []):
            height_stats["generatedIdCount"] += 1
            normalized, skip_reason = normalize_feature(feature, height_stats)

            if normalized is not None:
                normalized_buildings.append(normalized)
                continue

            skip_reasons[skip_reason] = skip_reasons.get(skip_reason, 0) + 1

        print(
            json.dumps(
                {
                    "sourceName": "overture-buildings",
                    "sourceType": "overture-bbox-query",
                    "buildings": normalized_buildings,
                    "queryBounds": {
                        "west": args.west,
                        "south": args.south,
                        "east": args.east,
                        "north": args.north
                    },
                    "heightSourceSummary": {
                        "explicitHeightCount": height_stats["explicitHeightCount"],
                        "derivedFloorCount": height_stats["derivedFloorCount"],
                        "skippedMissingHeightCount": height_stats["skippedMissingHeightCount"]
                    },
                    "skipReasons": skip_reasons,
                    "totalRawFeatureCount": len(payload.get("features", []))
                }
            )
        )
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
