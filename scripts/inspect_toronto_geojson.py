from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path
from typing import Any


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Inspect a Toronto building GeoJSON file.")
    parser.add_argument("path", help="Path to the GeoJSON file to inspect.")
    parser.add_argument(
        "--sample-limit",
        type=int,
        default=200,
        help="How many features to scan for property key discovery.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    path = Path(args.path)

    if not path.exists():
        raise FileNotFoundError(path)

    payload = json.loads(path.read_text(encoding="utf-8"))
    features = payload.get("features", [])

    print(f"path: {path}")
    print(f"type: {payload.get('type')}")
    print(f"feature_count: {len(features)}")

    geometry_counts: Counter[str] = Counter()
    property_keys: set[str] = set()
    first_properties: dict[str, Any] | None = None
    numeric_field_counts: Counter[str] = Counter()
    positive_numeric_field_counts: Counter[str] = Counter()

    for index, feature in enumerate(features):
        geometry = feature.get("geometry") or {}
        geometry_counts[str(geometry.get("type", "NULL"))] += 1

        properties = feature.get("properties") or {}

        if index < args.sample_limit:
            property_keys.update(properties.keys())

        for key, value in properties.items():
            if isinstance(value, (int, float)):
                numeric_field_counts[key] += 1

                if value > 0:
                    positive_numeric_field_counts[key] += 1

        if first_properties is None and properties:
            first_properties = properties

    print(f"geometry_types: {dict(geometry_counts)}")
    print(f"sample_property_keys: {sorted(property_keys)}")
    print(f"first_properties: {first_properties}")
    print(f"numeric_field_counts: {dict(numeric_field_counts)}")
    print(f"positive_numeric_field_counts: {dict(positive_numeric_field_counts)}")


if __name__ == "__main__":
    main()
