from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT_PATH = (
    WORKSPACE_ROOT
    / "data"
    / "processed"
    / "toronto"
    / "canopy"
    / "normalized"
    / "toronto-canopy.normalized.geojson"
)
DEFAULT_CHUNKS_DIR = WORKSPACE_ROOT / "data" / "processed" / "toronto" / "canopy" / "chunks"
DEFAULT_MANIFEST_PATH = (
    WORKSPACE_ROOT
    / "data"
    / "processed"
    / "toronto"
    / "canopy"
    / "manifest"
    / "toronto-canopy.chunk-manifest.json"
)
DEFAULT_RUNTIME_DIR = WORKSPACE_ROOT / "public" / "data" / "toronto-canopy"


def parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Split a normalized Toronto canopy dataset into simple spatial chunks."
    )
    parser.add_argument("--input", default=str(DEFAULT_INPUT_PATH))
    parser.add_argument("--chunks-dir", default=str(DEFAULT_CHUNKS_DIR))
    parser.add_argument("--manifest", default=str(DEFAULT_MANIFEST_PATH))
    parser.add_argument("--columns", type=int, default=12)
    parser.add_argument("--rows", type=int, default=12)
    parser.add_argument("--source-name", default="toronto-canopy")
    parser.add_argument("--source-type", default="chunked-canopy-json")
    parser.add_argument("--runtime-dir", default=str(DEFAULT_RUNTIME_DIR))
    parser.add_argument("--write-runtime-copy", action="store_true")
    return parser.parse_args()


def load_feature_collection(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))

    if payload.get("type") != "FeatureCollection":
        raise ValueError("Expected a GeoJSON FeatureCollection input.")

    return payload


def get_feature_bounds(feature: dict[str, Any]) -> tuple[float, float, float, float] | None:
    geometry = feature.get("geometry") or {}
    geometry_type = geometry.get("type")
    coordinates = geometry.get("coordinates")
    longitudes: list[float] = []
    latitudes: list[float] = []

    if geometry_type == "Polygon":
        polygons = [coordinates]
    elif geometry_type == "MultiPolygon":
        polygons = coordinates
    else:
        return None

    for polygon in polygons:
        if not polygon:
            continue
        for point in polygon[0]:
            longitudes.append(point[0])
            latitudes.append(point[1])

    if not longitudes or not latitudes:
        return None

    return min(longitudes), min(latitudes), max(longitudes), max(latitudes)


def get_representative_point(feature: dict[str, Any]) -> tuple[float, float] | None:
    representative_point = (feature.get("properties") or {}).get("representativePoint")

    if (
        isinstance(representative_point, dict)
        and isinstance(representative_point.get("longitude"), (int, float))
        and isinstance(representative_point.get("latitude"), (int, float))
    ):
        return float(representative_point["longitude"]), float(representative_point["latitude"])

    bounds = get_feature_bounds(feature)

    if bounds is None:
        return None

    west, south, east, north = bounds
    return (west + east) / 2, (south + north) / 2


def to_runtime_feature(feature: dict[str, Any]) -> dict[str, Any]:
    properties = feature.get("properties") or {}

    return {
      "type": "Feature",
      "geometry": feature.get("geometry"),
      "properties": {
          "id": str(properties.get("id", "")),
          "heightMeters": float(properties.get("heightMeters", 0)),
          "representativePoint": properties.get("representativePoint"),
          "leafOnTransmission": float(properties.get("leafOnTransmission", 0.42)),
          "leafOffTransmission": float(properties.get("leafOffTransmission", 0.76)),
      },
    }


def chunk_id_for_feature(
    longitude: float,
    latitude: float,
    west: float,
    south: float,
    cell_width: float,
    cell_height: float,
    columns: int,
    rows: int,
) -> tuple[str, int, int]:
    column = min(max(int((longitude - west) / cell_width), 0), columns - 1)
    row = min(max(int((latitude - south) / cell_height), 0), rows - 1)
    return f"canopy-r{row:02d}-c{column:02d}", row, column


def main() -> None:
    args = parse_arguments()
    input_path = Path(args.input)
    chunks_dir = Path(args.chunks_dir)
    manifest_path = Path(args.manifest)
    runtime_dir = Path(args.runtime_dir)

    if not input_path.exists():
        raise FileNotFoundError(
            f"Normalized Toronto canopy dataset not found at {input_path}. Run the canopy normalization step first."
        )

    feature_collection = load_feature_collection(input_path)
    features = feature_collection.get("features", [])
    valid_features: list[dict[str, Any]] = []
    all_longitudes: list[float] = []
    all_latitudes: list[float] = []

    for feature in features:
        bounds = get_feature_bounds(feature)
        if bounds is None:
            continue
        west, south, east, north = bounds
        all_longitudes.extend([west, east])
        all_latitudes.extend([south, north])
        valid_features.append(feature)

    if not valid_features:
        raise ValueError("No valid canopy features were found in the normalized dataset.")

    dataset_west = min(all_longitudes)
    dataset_south = min(all_latitudes)
    dataset_east = max(all_longitudes)
    dataset_north = max(all_latitudes)
    cell_width = (dataset_east - dataset_west) / args.columns
    cell_height = (dataset_north - dataset_south) / args.rows

    chunks_dir.mkdir(parents=True, exist_ok=True)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)

    runtime_chunks_dir = runtime_dir / "chunks"
    runtime_manifest_dir = runtime_dir / "manifest"
    if args.write_runtime_copy:
        runtime_chunks_dir.mkdir(parents=True, exist_ok=True)
        runtime_manifest_dir.mkdir(parents=True, exist_ok=True)

    chunk_buckets: dict[str, dict[str, Any]] = {}

    for feature in valid_features:
        representative_point = get_representative_point(feature)
        if representative_point is None:
            continue

        longitude, latitude = representative_point
        chunk_id, row, column = chunk_id_for_feature(
            longitude,
            latitude,
            dataset_west,
            dataset_south,
            cell_width,
            cell_height,
            args.columns,
            args.rows,
        )

        chunk = chunk_buckets.setdefault(
            chunk_id,
            {
                "id": chunk_id,
                "row": row,
                "column": column,
                "bounds": {
                    "west": dataset_west + column * cell_width,
                    "south": dataset_south + row * cell_height,
                    "east": dataset_east if column == args.columns - 1 else dataset_west + (column + 1) * cell_width,
                    "north": dataset_north if row == args.rows - 1 else dataset_south + (row + 1) * cell_height,
                },
                "features": [],
            },
        )
        chunk["features"].append(feature)

    manifest_chunks = []

    for chunk_id in sorted(chunk_buckets.keys()):
        chunk = chunk_buckets[chunk_id]
        output_filename = f"{chunk_id}.geojson"
        output_path = chunks_dir / output_filename
        output_payload = {"type": "FeatureCollection", "features": chunk["features"]}
        output_path.write_text(json.dumps(output_payload, indent=2), encoding="utf-8")

        if args.write_runtime_copy:
            runtime_payload = {
                "type": "FeatureCollection",
                "features": [to_runtime_feature(feature) for feature in chunk["features"]],
            }
            (runtime_chunks_dir / output_filename).write_text(
                json.dumps(runtime_payload, indent=2),
                encoding="utf-8",
            )

        manifest_chunks.append(
            {
                "id": chunk["id"],
                "row": chunk["row"],
                "column": chunk["column"],
                "file": output_filename,
                "relativePath": f"data/processed/toronto/canopy/chunks/{output_filename}",
                "bounds": chunk["bounds"],
                "featureCount": len(chunk["features"]),
            }
        )

    manifest_payload = {
        "sourceName": args.source_name,
        "sourceType": args.source_type,
        "chunkingStrategy": {"type": "fixed-grid", "columns": args.columns, "rows": args.rows},
        "datasetBounds": {
            "west": dataset_west,
            "south": dataset_south,
            "east": dataset_east,
            "north": dataset_north,
        },
        "totalFeatureCount": len(valid_features),
        "chunkCount": len(manifest_chunks),
        "chunks": manifest_chunks,
    }
    manifest_path.write_text(json.dumps(manifest_payload, indent=2), encoding="utf-8")

    if args.write_runtime_copy:
        (runtime_manifest_dir / manifest_path.name).write_text(
            json.dumps(manifest_payload, indent=2),
            encoding="utf-8",
        )

    print("Toronto canopy chunking complete.")
    print(f"Normalized canopy features read: {len(features)}")
    print(f"Chunks written: {len(manifest_chunks)}")
    print(f"Output chunks directory: {chunks_dir}")
    print(f"Output manifest: {manifest_path}")
    if args.write_runtime_copy:
        print(f"Runtime-ready canopy copies written to: {runtime_dir}")


if __name__ == "__main__":
    main()
