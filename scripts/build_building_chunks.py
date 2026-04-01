from __future__ import annotations

import json
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
INPUT_PATH = WORKSPACE_ROOT / "data" / "toronto-neighborhood-buildings.json"
OUTPUT_DIR = WORKSPACE_ROOT / "data" / "building-chunks"
GRID_COLUMNS = 2
GRID_ROWS = 2


def get_feature_bounds(feature: dict) -> tuple[float, float, float, float]:
    coordinates = feature["geometry"]["coordinates"][0]
    longitudes = [point[0] for point in coordinates]
    latitudes = [point[1] for point in coordinates]
    return min(longitudes), min(latitudes), max(longitudes), max(latitudes)


def main() -> None:
    source = json.loads(INPUT_PATH.read_text(encoding="utf-8"))
    features = source["features"]

    all_longitudes = []
    all_latitudes = []

    for feature in features:
      west, south, east, north = get_feature_bounds(feature)
      all_longitudes.extend([west, east])
      all_latitudes.extend([south, north])

    dataset_west = min(all_longitudes)
    dataset_east = max(all_longitudes)
    dataset_south = min(all_latitudes)
    dataset_north = max(all_latitudes)
    cell_width = (dataset_east - dataset_west) / GRID_COLUMNS
    cell_height = (dataset_north - dataset_south) / GRID_ROWS

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    chunks = {}

    for row in range(GRID_ROWS):
        for column in range(GRID_COLUMNS):
            chunk_id = f"toronto-demo-r{row}-c{column}"
            chunk_west = dataset_west + column * cell_width
            chunk_east = dataset_east if column == GRID_COLUMNS - 1 else chunk_west + cell_width
            chunk_south = dataset_south + row * cell_height
            chunk_north = dataset_north if row == GRID_ROWS - 1 else chunk_south + cell_height

            chunks[chunk_id] = {
                "id": chunk_id,
                "file": f"{chunk_id}.json",
                "bounds": {
                    "west": chunk_west,
                    "south": chunk_south,
                    "east": chunk_east,
                    "north": chunk_north,
                },
                "buildings": [],
            }

    for feature in features:
        properties = feature["properties"]
        longitude = properties["centerLongitude"]
        latitude = properties["centerLatitude"]
        column = min(int((longitude - dataset_west) / cell_width), GRID_COLUMNS - 1)
        row = min(int((latitude - dataset_south) / cell_height), GRID_ROWS - 1)
        chunk_id = f"toronto-demo-r{row}-c{column}"
        chunks[chunk_id]["buildings"].append(
            {
                "id": str(properties["id"]),
                "heightMeters": float(properties["heightMeters"]),
                "baseMeters": 0,
                "sourceType": "local-neighborhood-json",
                "center": {
                    "longitude": float(properties["centerLongitude"]),
                    "latitude": float(properties["centerLatitude"]),
                },
                "geometry": feature["geometry"],
            }
        )

    manifest = {
        "sourceName": "toronto-neighborhood-chunked-demo",
        "sourceType": "chunked-geojson",
        "totalBuildingCount": len(features),
        "chunks": [],
    }

    for chunk in chunks.values():
        buildings = chunk.pop("buildings")
        chunk["buildingCount"] = len(buildings)
        manifest["chunks"].append(chunk)
        (OUTPUT_DIR / chunk["file"]).write_text(
            json.dumps(
                {
                    "id": chunk["id"],
                    "sourceName": manifest["sourceName"],
                    "sourceType": manifest["sourceType"],
                    "buildings": buildings,
                },
                indent=2,
            ),
            encoding="utf-8",
        )

    (OUTPUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Wrote {len(manifest['chunks'])} chunks with {manifest['totalBuildingCount']} buildings")


if __name__ == "__main__":
    main()
