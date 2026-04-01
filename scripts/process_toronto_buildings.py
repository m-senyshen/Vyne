from __future__ import annotations

import argparse
import json
import math
from collections import Counter
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT_PATH = WORKSPACE_ROOT / "data" / "raw" / "toronto" / "toronto-3d-massing.geojson"
DEFAULT_OUTPUT_PATH = (
    WORKSPACE_ROOT
    / "data"
    / "processed"
    / "toronto"
    / "normalized"
    / "toronto-buildings.normalized.geojson"
)

HEIGHT_FIELD_CANDIDATES = [
    "MAX_HEIGHT",
    "height",
    "HEIGHT",
    "height_m",
    "heightMeters",
    "building_height",
    "roof_height",
    "ROOF_HT",
    "z_max",
    "Z_MAX",
]

SECONDARY_HEIGHT_FIELD_CANDIDATES = [
    "AVG_HEIGHT",
    "avg_height",
]

LEVEL_FIELD_CANDIDATES = [
    "building:levels",
    "BUILDING:LEVELS",
    "levels",
    "LEVELS",
]

BASE_FIELD_CANDIDATES = [
    "MIN_HEIGHT",
    "base",
    "BASE",
    "base_m",
    "baseMeters",
    "min_height",
    "z_min",
    "Z_MIN",
]

ID_FIELD_CANDIDATES = [
    "id",
    "ID",
    "building_id",
    "BUILDING_ID",
    "OBJECTID",
    "objectid",
    "gml_id",
]

HEIGHT_ABOVE_SEA_LEVEL_FIELD_CANDIDATES = [
    "HEIGHT_MSL",
]

SURFACE_ELEVATION_FIELD_CANDIDATES = [
    "SURF_ELEV",
]


def parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Normalize raw Toronto 3D Massing GeoJSON into Vyne's building schema. "
            "Raw files belong in data/raw/toronto and processed output belongs in "
            "data/processed/toronto."
        )
    )
    parser.add_argument(
        "--input",
        default=str(DEFAULT_INPUT_PATH),
        help="Path to the raw Toronto 3D Massing GeoJSON file.",
    )
    parser.add_argument(
        "--output",
        default=str(DEFAULT_OUTPUT_PATH),
        help="Path to the normalized output GeoJSON file.",
    )
    parser.add_argument(
        "--source-name",
        default="toronto-3d-massing",
        help="Human-readable source name written into each normalized feature.",
    )
    parser.add_argument(
        "--source-type",
        default="toronto-3d-massing-normalized",
        help="Source type label written into each normalized feature.",
    )
    return parser.parse_args()


def load_feature_collection(input_path: Path) -> dict[str, Any]:
    payload = json.loads(input_path.read_text(encoding="utf-8"))

    if payload.get("type") != "FeatureCollection":
        raise ValueError("Expected a GeoJSON FeatureCollection input.")

    return payload


def first_matching_field(properties: dict[str, Any], candidates: list[str]) -> tuple[str | None, Any]:
    for field_name in candidates:
        if field_name in properties and properties[field_name] not in (None, ""):
            return field_name, properties[field_name]

    return None, None


def parse_numeric(value: Any) -> float | None:
    if isinstance(value, (int, float)):
        return float(value)

    if isinstance(value, str):
        normalized = value.strip().lower().replace("m", "")

        try:
            return float(normalized)
        except ValueError:
            return None

    return None


def looks_like_web_mercator(longitude: float, latitude: float) -> bool:
    return abs(longitude) > 180 or abs(latitude) > 90


def web_mercator_to_lng_lat(x_value: float, y_value: float) -> list[float]:
    earth_radius = 6378137.0
    longitude = (x_value / earth_radius) * (180 / math.pi)
    latitude = (2 * math.atan(math.exp(y_value / earth_radius)) - (math.pi / 2)) * (180 / math.pi)
    return [longitude, latitude]


def normalize_ring(raw_ring: Any) -> list[list[float]] | None:
    if not isinstance(raw_ring, list):
        return None

    normalized_ring: list[list[float]] = []

    for point in raw_ring:
        if (
            not isinstance(point, list)
            or len(point) < 2
            or not isinstance(point[0], (int, float))
            or not isinstance(point[1], (int, float))
        ):
            continue

        longitude = float(point[0])
        latitude = float(point[1])

        if looks_like_web_mercator(longitude, latitude):
            longitude, latitude = web_mercator_to_lng_lat(longitude, latitude)

        normalized_ring.append([longitude, latitude])

    if len(normalized_ring) < 3:
        return None

    if normalized_ring[0] != normalized_ring[-1]:
        normalized_ring.append(normalized_ring[0])

    if len(normalized_ring) < 4:
        return None

    return normalized_ring


def get_ring_area(ring: list[list[float]]) -> float:
    area = 0.0

    for index in range(len(ring) - 1):
        longitude, latitude = ring[index]
        next_longitude, next_latitude = ring[index + 1]
        area += longitude * next_latitude - next_longitude * latitude

    return abs(area) / 2


def normalize_polygon_geometry(geometry: dict[str, Any]) -> dict[str, Any] | None:
    geometry_type = geometry.get("type")
    coordinates = geometry.get("coordinates")

    if geometry_type == "Polygon" and isinstance(coordinates, list) and coordinates:
        normalized_ring = normalize_ring(coordinates[0])

        if normalized_ring is None:
            return None

        return {
            "type": "Polygon",
            "coordinates": [normalized_ring],
        }

    if geometry_type == "MultiPolygon" and isinstance(coordinates, list):
        candidate_rings: list[list[list[float]]] = []

        for polygon in coordinates:
            if not isinstance(polygon, list) or not polygon:
                continue

            normalized_ring = normalize_ring(polygon[0])

            if normalized_ring is not None:
                candidate_rings.append(normalized_ring)

        if not candidate_rings:
            return None

        # For the app's current 3D extrusion and future obstruction/shadow pipeline, we keep one
        # valid footprint per building. If the raw source contains a MultiPolygon, we use the
        # largest outer footprint so the normalized runtime schema stays consistent and predictable.
        largest_ring = max(candidate_rings, key=get_ring_area)
        return {
            "type": "Polygon",
            "coordinates": [largest_ring],
        }

    return None


def normalize_feature(
    feature: dict[str, Any],
    index: int,
    source_name: str,
    source_type: str,
    used_fields: Counter[str],
) -> tuple[dict[str, Any] | None, str | None]:
    geometry = feature.get("geometry")
    properties = feature.get("properties") or {}

    if not geometry:
        return None, "missing_geometry"

    normalized_geometry = normalize_polygon_geometry(geometry)

    if normalized_geometry is None:
        return None, "invalid_polygon_geometry"

    id_field_name, raw_id = first_matching_field(properties, ID_FIELD_CANDIDATES)
    height_field_name, raw_height = first_matching_field(properties, HEIGHT_FIELD_CANDIDATES)
    secondary_height_field_name, raw_secondary_height = first_matching_field(
        properties, SECONDARY_HEIGHT_FIELD_CANDIDATES
    )
    base_field_name, raw_base = first_matching_field(properties, BASE_FIELD_CANDIDATES)
    level_field_name, raw_levels = first_matching_field(properties, LEVEL_FIELD_CANDIDATES)
    height_msl_field_name, raw_height_msl = first_matching_field(
        properties, HEIGHT_ABOVE_SEA_LEVEL_FIELD_CANDIDATES
    )
    surface_elevation_field_name, raw_surface_elevation = first_matching_field(
        properties, SURFACE_ELEVATION_FIELD_CANDIDATES
    )

    height_meters = parse_numeric(raw_height)
    height_source_label = f"height:{height_field_name}" if height_field_name else None
    base_meters = parse_numeric(raw_base)

    if (height_meters is None or height_meters <= 0) and raw_secondary_height not in (None, ""):
        secondary_height = parse_numeric(raw_secondary_height)

        if secondary_height is not None and secondary_height > 0:
            height_meters = secondary_height
            height_source_label = f"height-secondary:{secondary_height_field_name}"

    if height_meters is None or height_meters <= 0:
        height_msl = parse_numeric(raw_height_msl)
        surface_elevation = parse_numeric(raw_surface_elevation)

        if (
            height_msl is not None
            and surface_elevation is not None
            and height_msl > surface_elevation
        ):
            height_meters = height_msl - surface_elevation
            height_source_label = f"height-derived:{height_msl_field_name}-{surface_elevation_field_name}"

    if (height_meters is None or height_meters <= 0) and raw_levels not in (None, ""):
        level_count = parse_numeric(raw_levels)

        if level_count is not None and level_count > 0:
            height_meters = level_count * 3.2
            height_source_label = f"height-from-levels:{level_field_name}"

    # A valid height is required for the later 3D extrusion and shadow pipeline.
    if height_meters is None or height_meters <= 0:
        return None, "missing_valid_height"

    normalized_id = str(raw_id if raw_id not in (None, "") else f"toronto-building-{index + 1}")

    if id_field_name:
        used_fields[f"id:{id_field_name}"] += 1

    if height_source_label:
        used_fields[height_source_label] += 1

    if base_field_name:
        used_fields[f"base:{base_field_name}"] += 1

    return {
        "type": "Feature",
        "geometry": normalized_geometry,
        "properties": {
            "id": normalized_id,
            "heightMeters": height_meters,
            "baseMeters": max(0.0, base_meters or 0.0),
            "sourceType": source_type,
            "sourceName": source_name,
        },
    }, None


def main() -> None:
    args = parse_arguments()
    input_path = Path(args.input)
    output_path = Path(args.output)

    if not input_path.exists():
        raise FileNotFoundError(
            f"Raw Toronto source not found at {input_path}. Place the downloaded source file in "
            "data/raw/toronto or pass --input."
        )

    feature_collection = load_feature_collection(input_path)
    source_features = feature_collection.get("features", [])
    normalized_features: list[dict[str, Any]] = []
    used_fields: Counter[str] = Counter()
    skip_reasons: Counter[str] = Counter()
    normalized_heights: list[float] = []
    raw_geometry_types: Counter[str] = Counter()
    raw_property_keys: set[str] = set()

    for index, feature in enumerate(source_features):
        geometry = feature.get("geometry")
        raw_geometry_types[str((geometry or {}).get("type", "NULL"))] += 1
        raw_property_keys.update((feature.get("properties") or {}).keys())

        if not geometry or geometry.get("type") not in ("Polygon", "MultiPolygon"):
            skip_reasons["unsupported_geometry_type"] += 1
            continue

        normalized_feature, skip_reason = normalize_feature(
            feature=feature,
            index=index,
            source_name=args.source_name,
            source_type=args.source_type,
            used_fields=used_fields,
        )

        if normalized_feature is None:
            skip_reasons[skip_reason or "unknown"] += 1
            continue

        normalized_features.append(normalized_feature)
        normalized_heights.append(
            float(normalized_feature["properties"]["heightMeters"])
        )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_payload = {
        "type": "FeatureCollection",
        "features": normalized_features,
    }
    output_path.write_text(json.dumps(output_payload, indent=2), encoding="utf-8")

    print("Toronto building preprocessing complete.")
    print(f"Total source features read: {len(source_features)}")
    print(f"Total normalized features written: {len(normalized_features)}")
    print(f"Raw geometry types seen: {dict(raw_geometry_types)}")
    print(f"Output file path: {output_path}")
    if normalized_heights:
        average_height = sum(normalized_heights) / len(normalized_heights)
        print(f"Min normalized height (m): {min(normalized_heights):.2f}")
        print(f"Max normalized height (m): {max(normalized_heights):.2f}")
        print(f"Average normalized height (m): {average_height:.2f}")
    else:
        print("No valid normalized buildings were produced.")
        print(f"Raw property keys discovered: {sorted(raw_property_keys)}")

    if skip_reasons:
        print("Skip reasons:")
        for reason, count in skip_reasons.most_common():
            print(f"  {reason}: {count}")

    if used_fields:
        print("Mapped source fields used:")
        for field_name, count in used_fields.most_common():
            print(f"  {field_name} -> {count}")
    else:
        print("No recognized source fields were used for id/height/base mapping.")

    print("Next pipeline TODOs:")
    print("  1. Split the normalized dataset into spatial chunks.")
    print("  2. Or convert the normalized dataset to vector tiles / PMTiles.")
    print("  3. Load only visible buildings in the current app viewport.")
    print("  4. Reuse the same normalized buildings for shadow analysis.")


if __name__ == "__main__":
    main()
