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
    / "normalized"
    / "toronto-buildings.normalized.geojson"
)
DEFAULT_CHUNKS_DIR = WORKSPACE_ROOT / "data" / "processed" / "toronto" / "chunks"
DEFAULT_MANIFEST_PATH = (
    WORKSPACE_ROOT
    / "data"
    / "processed"
    / "toronto"
    / "manifest"
    / "toronto-buildings.chunk-manifest.json"
)
DEFAULT_SUMMARY_PATH = (
    WORKSPACE_ROOT
    / "data"
    / "processed"
    / "toronto"
    / "manifest"
    / "toronto-buildings.chunk-summary.json"
)
DEFAULT_RUNTIME_DIR = WORKSPACE_ROOT / "public" / "data" / "toronto-3d-massing"


def parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Split a normalized Toronto building GeoJSON dataset into simple spatial chunks. "
            "This is an offline preprocessing step and does not change the live app runtime."
        )
    )
    parser.add_argument(
        "--input",
        default=str(DEFAULT_INPUT_PATH),
        help="Path to the normalized Toronto building GeoJSON file.",
    )
    parser.add_argument(
        "--chunks-dir",
        default=str(DEFAULT_CHUNKS_DIR),
        help="Directory where chunk GeoJSON files will be written.",
    )
    parser.add_argument(
        "--manifest",
        default=str(DEFAULT_MANIFEST_PATH),
        help="Path to the chunk manifest JSON file.",
    )
    parser.add_argument(
        "--columns",
        type=int,
        default=12,
        help="Number of grid columns for chunking.",
    )
    parser.add_argument(
        "--rows",
        type=int,
        default=12,
        help="Number of grid rows for chunking.",
    )
    parser.add_argument(
        "--source-name",
        default="toronto-3d-massing",
        help="Source name to write into the manifest.",
    )
    parser.add_argument(
        "--source-type",
        default="chunked-geojson",
        help="Source type to write into the manifest.",
    )
    parser.add_argument(
        "--summary",
        default=str(DEFAULT_SUMMARY_PATH),
        help="Path to the chunk summary JSON file.",
    )
    parser.add_argument(
        "--runtime-dir",
        default=str(DEFAULT_RUNTIME_DIR),
        help="Directory for optional runtime-ready manifest/chunk copies served by Next.js.",
    )
    parser.add_argument(
        "--write-runtime-copy",
        action="store_true",
        help="Also write runtime-ready copies to the public runtime directory.",
    )
    return parser.parse_args()


def load_feature_collection(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))

    if payload.get("type") != "FeatureCollection":
        raise ValueError("Expected a GeoJSON FeatureCollection input.")

    return payload


def get_polygon_bounds(coordinates: list[list[float]]) -> tuple[float, float, float, float]:
    longitudes = [point[0] for point in coordinates]
    latitudes = [point[1] for point in coordinates]
    return min(longitudes), min(latitudes), max(longitudes), max(latitudes)


def get_feature_bounds(feature: dict[str, Any]) -> tuple[float, float, float, float] | None:
    geometry = feature.get("geometry") or {}
    geometry_type = geometry.get("type")
    coordinates = geometry.get("coordinates")

    if geometry_type == "Polygon" and coordinates:
        return get_polygon_bounds(coordinates[0])

    if geometry_type == "MultiPolygon" and coordinates:
        longitudes: list[float] = []
        latitudes: list[float] = []

        for polygon in coordinates:
            if not polygon:
                continue

            west, south, east, north = get_polygon_bounds(polygon[0])
            longitudes.extend([west, east])
            latitudes.extend([south, north])

        if longitudes and latitudes:
            return min(longitudes), min(latitudes), max(longitudes), max(latitudes)

    return None


def get_representative_point(feature: dict[str, Any]) -> tuple[float, float] | None:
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
            "baseMeters": max(0.0, float(properties.get("baseMeters", 0) or 0)),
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
    return f"toronto-r{row:02d}-c{column:02d}", row, column


def main() -> None:
    args = parse_arguments()
    input_path = Path(args.input)
    chunks_dir = Path(args.chunks_dir)
    manifest_path = Path(args.manifest)
    summary_path = Path(args.summary)
    runtime_dir = Path(args.runtime_dir)

    if not input_path.exists():
        raise FileNotFoundError(
            f"Normalized Toronto building dataset not found at {input_path}. "
            "Run the normalization step first or pass --input."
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
        sample_properties = None

        for feature in features[:5]:
            if feature.get("properties"):
                sample_properties = feature.get("properties")
                break

        raise ValueError(
            "No valid building features were found in the normalized dataset.\n"
            f"Input feature count: {len(features)}\n"
            "Expected valid Polygon or MultiPolygon geometry plus normalized runtime fields.\n"
            f"Sample properties: {sample_properties}"
        )

    dataset_west = min(all_longitudes)
    dataset_south = min(all_latitudes)
    dataset_east = max(all_longitudes)
    dataset_north = max(all_latitudes)
    cell_width = (dataset_east - dataset_west) / args.columns
    cell_height = (dataset_north - dataset_south) / args.rows

    chunks_dir.mkdir(parents=True, exist_ok=True)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    summary_path.parent.mkdir(parents=True, exist_ok=True)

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
            longitude=longitude,
            latitude=latitude,
            west=dataset_west,
            south=dataset_south,
            cell_width=cell_width,
            cell_height=cell_height,
            columns=args.columns,
            rows=args.rows,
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
    building_counts = []
    total_features_written = 0

    for chunk_id in sorted(chunk_buckets.keys()):
        chunk = chunk_buckets[chunk_id]
        output_filename = f"{chunk_id}.geojson"
        output_path = chunks_dir / output_filename
        chunk_feature_count = len(chunk["features"])
        total_features_written += chunk_feature_count
        building_counts.append(chunk_feature_count)

        output_payload = {
            "type": "FeatureCollection",
            "features": chunk["features"],
        }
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
                "relativePath": f"data/processed/toronto/chunks/{output_filename}",
                "bounds": chunk["bounds"],
                "buildingCount": chunk_feature_count,
            }
        )

    manifest_payload = {
        "sourceName": args.source_name,
        "sourceType": args.source_type,
        "chunkingStrategy": {
            "type": "fixed-grid",
            "columns": args.columns,
            "rows": args.rows,
        },
        "datasetBounds": {
            "west": dataset_west,
            "south": dataset_south,
            "east": dataset_east,
            "north": dataset_north,
        },
        "totalBuildingCount": total_features_written,
        "chunkCount": len(manifest_chunks),
        "chunks": manifest_chunks,
    }
    manifest_path.write_text(json.dumps(manifest_payload, indent=2), encoding="utf-8")

    if args.write_runtime_copy:
        (runtime_manifest_dir / manifest_path.name).write_text(
            json.dumps(manifest_payload, indent=2),
            encoding="utf-8",
        )

    min_buildings = min(building_counts) if building_counts else 0
    max_buildings = max(building_counts) if building_counts else 0
    average_count = (total_features_written / len(manifest_chunks)) if manifest_chunks else 0
    unusually_large_threshold = max(50, average_count * 3) if manifest_chunks else 50
    oversized_chunks = [
        chunk["id"]
        for chunk in manifest_chunks
        if chunk["buildingCount"] > unusually_large_threshold
    ]
    summary_payload = {
        "normalizedBuildingCount": len(features),
        "chunkCount": len(manifest_chunks),
        "totalBuildingsWritten": total_features_written,
        "minBuildingsPerChunk": min_buildings,
        "maxBuildingsPerChunk": max_buildings,
        "averageBuildingsPerChunk": average_count,
        "unusuallyLargeThreshold": unusually_large_threshold,
        "oversizedChunks": oversized_chunks,
        "manifestPath": str(manifest_path),
    }
    summary_path.write_text(json.dumps(summary_payload, indent=2), encoding="utf-8")

    print("Toronto building chunking complete.")
    print(f"Normalized buildings read: {len(features)}")
    print(f"Chunks written: {len(manifest_chunks)}")
    print(f"Total buildings written: {total_features_written}")
    print(f"Output chunks directory: {chunks_dir}")
    print(f"Output manifest: {manifest_path}")
    print(f"Chunk summary: {summary_path}")
    if args.write_runtime_copy:
        print(f"Runtime-ready copies written to: {runtime_dir}")

    if building_counts:
        print(f"Min buildings per chunk: {min_buildings}")
        print(f"Max buildings per chunk: {max_buildings}")
        print(f"Average buildings per chunk: {average_count:.2f}")

        if oversized_chunks:
            print("Warning: unusually large chunks detected -> " + ", ".join(oversized_chunks))

    print("Next app step:")
    print("  1. Teach getBuildingsForViewport(...) to read this manifest.")
    print("  2. Find chunks intersecting the current map bounds.")
    print("  3. Load only those chunk files.")
    print("  4. Merge visible buildings into the existing MapLibre GeoJSON source.")


if __name__ == "__main__":
    main()
