from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT_PATH = WORKSPACE_ROOT / "data" / "raw" / "toronto" / "toronto-canopy.geojson"
DEFAULT_OUTPUT_PATH = (
    WORKSPACE_ROOT
    / "data"
    / "processed"
    / "toronto"
    / "canopy"
    / "normalized"
    / "toronto-canopy.normalized.geojson"
)

HEIGHT_FIELD_CANDIDATES = [
    "height",
    "HEIGHT",
    "height_m",
    "heightMeters",
    "avg_height",
    "AVG_HEIGHT",
    "tree_height",
    "TREE_HEIGHT",
]

ID_FIELD_CANDIDATES = [
    "id",
    "ID",
    "OBJECTID",
    "objectid",
    "canopy_id",
]


def parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Normalize raw Toronto canopy GeoJSON into Vyne's canopy schema. "
            "Raw canopy files belong in data/raw/toronto and processed output belongs in "
            "data/processed/toronto/canopy."
        )
    )
    parser.add_argument("--input", default=str(DEFAULT_INPUT_PATH))
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT_PATH))
    parser.add_argument("--source-name", default="toronto-canopy")
    parser.add_argument("--source-type", default="toronto-canopy-normalized")
    parser.add_argument("--leaf-on-transmission", type=float, default=0.42)
    parser.add_argument("--leaf-off-transmission", type=float, default=0.76)
    parser.add_argument("--default-height", type=float, default=12.0)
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

        normalized_ring.append([float(point[0]), float(point[1])])

    if len(normalized_ring) < 3:
        return None

    if normalized_ring[0] != normalized_ring[-1]:
        normalized_ring.append(normalized_ring[0])

    if len(normalized_ring) < 4:
        return None

    return normalized_ring


def normalize_geometry(geometry: dict[str, Any]) -> dict[str, Any] | None:
    geometry_type = geometry.get("type")
    coordinates = geometry.get("coordinates")

    if geometry_type == "Polygon" and isinstance(coordinates, list) and coordinates:
        normalized_rings = [normalize_ring(ring) for ring in coordinates if normalize_ring(ring) is not None]
        if not normalized_rings:
            return None
        return {"type": "Polygon", "coordinates": normalized_rings}

    if geometry_type == "MultiPolygon" and isinstance(coordinates, list):
        normalized_polygons = []
        for polygon in coordinates:
            if not isinstance(polygon, list) or not polygon:
                continue
            normalized_rings = [normalize_ring(ring) for ring in polygon if normalize_ring(ring) is not None]
            if normalized_rings:
                normalized_polygons.append(normalized_rings)
        if not normalized_polygons:
            return None
        return {"type": "MultiPolygon", "coordinates": normalized_polygons}

    return None


def get_representative_point(geometry: dict[str, Any]) -> dict[str, float]:
    if geometry["type"] == "Polygon":
        ring = geometry["coordinates"][0]
    else:
        ring = geometry["coordinates"][0][0]

    longitude = sum(point[0] for point in ring) / len(ring)
    latitude = sum(point[1] for point in ring) / len(ring)

    return {"longitude": longitude, "latitude": latitude}


def main() -> None:
    args = parse_arguments()
    input_path = Path(args.input)
    output_path = Path(args.output)

    if not input_path.exists():
        raise FileNotFoundError(
            f"Raw Toronto canopy source not found at {input_path}. Place the raw file in "
            "data/raw/toronto or pass --input."
        )

    feature_collection = load_feature_collection(input_path)
    source_features = feature_collection.get("features", [])
    normalized_features: list[dict[str, Any]] = []
    skipped_missing_geometry = 0
    skipped_invalid_geometry = 0
    normalized_count = 0
    used_height_field = None
    used_id_field = None

    for index, feature in enumerate(source_features):
        geometry = feature.get("geometry")
        properties = feature.get("properties") or {}

        if not geometry:
            skipped_missing_geometry += 1
            continue

        normalized_geometry = normalize_geometry(geometry)

        if normalized_geometry is None:
            skipped_invalid_geometry += 1
            continue

        id_field_name, raw_id = first_matching_field(properties, ID_FIELD_CANDIDATES)
        height_field_name, raw_height = first_matching_field(properties, HEIGHT_FIELD_CANDIDATES)
        height_meters = parse_numeric(raw_height)

        if height_meters is None or height_meters <= 0:
            height_meters = args.default_height

        representative_point = get_representative_point(normalized_geometry)
        normalized_features.append(
            {
                "type": "Feature",
                "geometry": normalized_geometry,
                "properties": {
                    "id": str(raw_id if raw_id not in (None, "") else f"toronto-canopy-{index + 1}"),
                    "heightMeters": height_meters,
                    "representativePoint": representative_point,
                    "leafOnTransmission": args.leaf_on_transmission,
                    "leafOffTransmission": args.leaf_off_transmission,
                    "sourceType": args.source_type,
                    "sourceName": args.source_name,
                },
            }
        )
        normalized_count += 1
        if id_field_name:
            used_id_field = id_field_name
        if height_field_name:
            used_height_field = height_field_name

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps({"type": "FeatureCollection", "features": normalized_features}, indent=2),
        encoding="utf-8",
    )

    print("Toronto canopy preprocessing complete.")
    print(f"Total source features read: {len(source_features)}")
    print(f"Total normalized canopy features written: {normalized_count}")
    print(f"Features skipped due to missing geometry: {skipped_missing_geometry}")
    print(f"Features skipped due to invalid geometry: {skipped_invalid_geometry}")
    print(f"Output file path: {output_path}")
    if used_height_field:
        print(f"Height field used: {used_height_field}")
    if used_id_field:
        print(f"ID field used: {used_id_field}")
    print("Next canopy pipeline TODOs:")
    print("  1. Split the normalized canopy dataset into spatial chunks.")
    print("  2. Write runtime-ready canopy chunks and manifest.")
    print("  3. Load only visible canopy chunks in the app viewport.")
    print("  4. Reuse the same canopy geometry for tree-filtering analysis.")


if __name__ == "__main__":
    main()
