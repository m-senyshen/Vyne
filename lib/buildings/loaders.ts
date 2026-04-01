import {
  buildingChunkManifest,
  buildingChunkManifestEntries,
  getBuildingChunkById
} from "@/data/building-chunks";
import {
  intersectsViewport,
  type BuildingLoadingStrategy,
  type BuildingDataset,
  type BuildingRecord,
  type ViewportBounds
} from "@/lib/buildings/model";

export type BuildingLoadOptions = {
  viewport?: ViewportBounds | null;
  zoom?: number;
  includeOffViewportChunkBuildings?: boolean;
};

export type BuildingViewportSelection = {
  sourceName: string;
  sourceType: BuildingDataset["sourceType"];
  loadingStrategy: BuildingLoadingStrategy;
  buildings: BuildingRecord[];
  queryBounds?: ViewportBounds | null;
  heightSourceSummary?: {
    explicitHeightCount: number;
    derivedFloorCount: number;
    skippedMissingHeightCount: number;
  } | null;
  runtimeBasePath?: string | null;
  runtimeManifestPath?: string | null;
  loadedChunkIds: string[];
  loadedChunkCount: number;
  totalChunkCount: number;
};

export function loadBuildingDataset(): BuildingDataset {
  return {
    sourceName: buildingChunkManifest.sourceName,
    sourceType: buildingChunkManifest.sourceType,
    buildings: buildingChunkManifestEntries.flatMap((chunk) => {
      return getBuildingChunkById(chunk.id)?.buildings ?? [];
    })
  };
}

export function getBuildingsForViewport(options: BuildingLoadOptions = {}): BuildingRecord[] {
  return getBuildingSelectionForViewport(options).buildings;
}

export function getBuildingSelectionForViewport(
  options: BuildingLoadOptions = {}
): BuildingViewportSelection {
  const viewport = options.viewport ?? null;
  const activeChunks =
    viewport === null
      ? buildingChunkManifestEntries
      : buildingChunkManifestEntries.filter((chunk) => {
          const chunkBounds: ViewportBounds = chunk.bounds;
          return boundsIntersect(chunkBounds, viewport);
        });

  // This chunked prototype keeps the current local files, but changes the access pattern so the
  // app only works with intersecting chunks. The next Toronto-wide step can swap these local chunk
  // imports for remote chunk requests, vector tiles, or PMTiles without changing the rest of the
  // app's building schema.
  const buildings = activeChunks.flatMap((chunk) => {
    const chunkData = getBuildingChunkById(chunk.id);

    if (!chunkData) {
      return [];
    }

    if (!viewport || options.includeOffViewportChunkBuildings) {
      return chunkData.buildings;
    }

    return chunkData.buildings.filter((building) => intersectsViewport(building, viewport));
  });

  return {
    sourceName: buildingChunkManifest.sourceName,
    sourceType: buildingChunkManifest.sourceType,
    loadingStrategy: "chunked-viewport",
    buildings,
    queryBounds: viewport,
    heightSourceSummary: null,
    runtimeBasePath: null,
    runtimeManifestPath: null,
    loadedChunkIds: activeChunks.map((chunk) => chunk.id),
    loadedChunkCount: activeChunks.length,
    totalChunkCount: buildingChunkManifestEntries.length
  };
}

function boundsIntersect(first: ViewportBounds, second: ViewportBounds) {
  return !(
    first.east < second.west ||
    first.west > second.east ||
    first.north < second.south ||
    first.south > second.north
  );
}
