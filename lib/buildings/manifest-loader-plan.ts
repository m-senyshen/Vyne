import type { ViewportBounds } from "@/lib/buildings/model";

export type ProcessedChunkManifestEntry = {
  id: string;
  file: string;
  relativePath: string;
  bounds: ViewportBounds;
  buildingCount: number;
};

export type ProcessedChunkManifest = {
  sourceName: string;
  sourceType: string;
  totalBuildingCount: number;
  chunkCount: number;
  chunks: ProcessedChunkManifestEntry[];
};

export function getIntersectingManifestChunks(
  manifest: ProcessedChunkManifest,
  viewport: ViewportBounds
) {
  return manifest.chunks.filter((chunk) => {
    return !(
      chunk.bounds.east < viewport.west ||
      chunk.bounds.west > viewport.east ||
      chunk.bounds.north < viewport.south ||
      chunk.bounds.south > viewport.north
    );
  });
}

// Future Toronto-wide runtime plan:
// 1. Load the processed chunk manifest.
// 2. Find intersecting chunks for the current viewport.
// 3. Fetch only those chunk files.
// 4. Merge their normalized building features into one GeoJSON source.
// 5. Keep using MapLibre fill-extrusion for 3D display.
// 6. Later reuse those same visible buildings for shadow analysis.
