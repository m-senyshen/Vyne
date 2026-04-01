from __future__ import annotations

import subprocess
import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
RAW_INPUT_PATH = WORKSPACE_ROOT / "data" / "raw" / "toronto" / "toronto-3d-massing.geojson"
NORMALIZED_OUTPUT_PATH = (
    WORKSPACE_ROOT
    / "data"
    / "processed"
    / "toronto"
    / "normalized"
    / "toronto-buildings.normalized.geojson"
)
PUBLIC_RUNTIME_PATH = WORKSPACE_ROOT / "public" / "data" / "toronto-3d-massing"


def run_step(label: str, command: list[str]) -> None:
    print(f"[Vyne] {label}...")
    print("        " + " ".join(command))
    completed = subprocess.run(command, cwd=WORKSPACE_ROOT)

    if completed.returncode != 0:
        raise SystemExit(completed.returncode)


def main() -> None:
    if not RAW_INPUT_PATH.exists():
        raise FileNotFoundError(
            "Toronto 3D Massing raw input not found.\n"
            f"Expected raw file path: {RAW_INPUT_PATH}\n"
            "Place the citywide raw GeoJSON there, then rerun this script."
        )

    print("[Vyne] Building Toronto-wide runtime output")
    print(f"[Vyne] Raw input: {RAW_INPUT_PATH}")
    print(f"[Vyne] Normalized output: {NORMALIZED_OUTPUT_PATH}")
    print(f"[Vyne] Public runtime output: {PUBLIC_RUNTIME_PATH}")

    run_step(
        "Normalize Toronto 3D Massing",
        [
            sys.executable,
            "scripts/process_toronto_buildings.py",
            "--input",
            str(RAW_INPUT_PATH),
            "--output",
            str(NORMALIZED_OUTPUT_PATH),
            "--source-name",
            "toronto-3d-massing",
            "--source-type",
            "toronto-3d-massing-normalized",
        ],
    )
    run_step(
        "Chunk normalized Toronto buildings and write runtime output",
        [
            sys.executable,
            "scripts/chunk_toronto_buildings.py",
            "--input",
            str(NORMALIZED_OUTPUT_PATH),
            "--source-name",
            "toronto-3d-massing",
            "--source-type",
            "chunked-geojson",
            "--write-runtime-copy",
        ],
    )

    print("[Vyne] Toronto runtime build complete.")
    print(f"[Vyne] Runtime manifest: {PUBLIC_RUNTIME_PATH / 'manifest' / 'toronto-buildings.chunk-manifest.json'}")
    print(f"[Vyne] Runtime chunks dir: {PUBLIC_RUNTIME_PATH / 'chunks'}")


if __name__ == "__main__":
    main()
