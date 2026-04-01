import {
  BUILDING_RUNTIME_BASE_PATH,
  BUILDING_RUNTIME_FALLBACK_BASE_PATH
} from "@/lib/buildings/runtime-config";
import type {
  BuildingDataset,
  BuildingLoadingStrategy,
  BuildingRecord,
  ViewportBounds
} from "@/lib/buildings/model";
import { hasValidExtrusionHeight, normalizePolygonGeometry } from "@/lib/buildings/quality";
import type { BuildingViewportSelection } from "@/lib/buildings/loaders";

type RuntimeManifestChunk = {
  id: string;
  file: string;
  relativePath: string;
  bounds: ViewportBounds;
  buildingCount: number;
};

type RuntimeManifest = {
  sourceName: string;
  sourceType: BuildingDataset["sourceType"];
  totalBuildingCount: number;
  chunkCount: number;
  chunks: RuntimeManifestChunk[];
};

type RuntimeChunkFile = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: BuildingRecord["geometry"];
    // Runtime chunks intentionally keep only the minimal fields needed by the browser.
    // Source metadata lives in the manifest so citywide payloads stay smaller.
    properties: {
      id: string;
      heightMeters: number;
      baseMeters?: number;
    };
  }>;
};

export type RuntimeManifestResult = {
  manifest: RuntimeManifest;
  basePath: string;
  manifestPath: string;
};

function getGeometryCenter(geometry: BuildingRecord["geometry"]) {
  const ring = geometry.coordinates[0] ?? [];

  if (ring.length === 0) {
    return {
      latitude: 0,
      longitude: 0
    };
  }

  const longitude =
    ring.reduce((sum, [pointLongitude]) => sum + pointLongitude, 0) / ring.length;
  const latitude =
    ring.reduce((sum, [, pointLatitude]) => sum + pointLatitude, 0) / ring.length;

  return {
    latitude,
    longitude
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

async function fetchManifestAtBasePath(basePath: string): Promise<RuntimeManifestResult> {
  const manifestPath = `${basePath}/manifest/toronto-buildings.chunk-manifest.json`;
  const response = await fetch(manifestPath);

  if (!response.ok) {
    throw new Error(`Failed to load building manifest from ${basePath}: ${response.status}`);
  }

  const manifest = (await response.json()) as RuntimeManifest;
  console.info("Vyne runtime manifest loaded", {
    basePath,
    manifestPath,
    sourceName: manifest.sourceName,
    sourceType: manifest.sourceType,
    chunkCount: manifest.chunkCount,
    totalBuildingCount: manifest.totalBuildingCount,
    datasetBounds: manifest.chunks.length > 0 ? {
      west: Math.min(...manifest.chunks.map((chunk) => chunk.bounds.west)),
      south: Math.min(...manifest.chunks.map((chunk) => chunk.bounds.south)),
      east: Math.max(...manifest.chunks.map((chunk) => chunk.bounds.east)),
      north: Math.max(...manifest.chunks.map((chunk) => chunk.bounds.north))
    } : null
  });

  return {
    manifest,
    basePath,
    manifestPath
  };
}

export async function fetchRuntimeBuildingManifest() {
  try {
    return await fetchManifestAtBasePath(BUILDING_RUNTIME_BASE_PATH);
  } catch (primaryError) {
    if (BUILDING_RUNTIME_BASE_PATH === BUILDING_RUNTIME_FALLBACK_BASE_PATH) {
      throw primaryError;
    }

    console.warn("Vyne primary runtime manifest path unavailable, trying fallback path.", {
      primaryBasePath: BUILDING_RUNTIME_BASE_PATH,
      fallbackBasePath: BUILDING_RUNTIME_FALLBACK_BASE_PATH,
      error: primaryError
    });

    return fetchManifestAtBasePath(BUILDING_RUNTIME_FALLBACK_BASE_PATH);
  }
}

export async function fetchRuntimeBuildingSelection(options: {
  viewport: ViewportBounds | null;
  includeOffViewportChunkBuildings?: boolean;
}): Promise<BuildingViewportSelection> {
  const { manifest, basePath, manifestPath } = await fetchRuntimeBuildingManifest();
  const viewport = options.viewport;
  const activeChunks =
    viewport === null
      ? manifest.chunks
      : manifest.chunks.filter((chunk) => boundsIntersect(chunk.bounds, viewport));

  console.info("Vyne runtime chunk selection", {
    viewportBounds: viewport,
    intersectingChunkIds: activeChunks.map((chunk) => chunk.id),
    requestedChunkCount: activeChunks.length
  });

  const chunkPayloads = await Promise.all(
    activeChunks.map(async (chunk) => {
      const response = await fetch(`${basePath}/chunks/${chunk.file}`);

      if (!response.ok) {
        throw new Error(`Failed to load chunk ${chunk.id}: ${response.status}`);
      }

      return {
        chunkId: chunk.id,
        payload: (await response.json()) as RuntimeChunkFile
      };
    })
  );

  const buildings = chunkPayloads.flatMap(({ payload }) => {
    const chunkBuildings: BuildingRecord[] = payload.features.flatMap((feature) => {
      const properties = feature.properties;
      // Runtime validation keeps the live map stable even if a processed chunk contains a bad
      // feature. Shadow analysis later will rely on the same cleaned footprint and height fields.
      const normalizedGeometry = normalizePolygonGeometry(feature.geometry);

      if (!normalizedGeometry) {
        return [];
      }

      const heightMeters = Number(properties.heightMeters);
      const baseMeters = Number(properties.baseMeters ?? 0);
      const building = {
        id: String(properties.id),
        heightMeters,
        baseMeters: Number.isFinite(baseMeters) ? Math.max(0, baseMeters) : 0,
        sourceType: manifest.sourceType,
        sourceName: manifest.sourceName,
        center: getGeometryCenter(normalizedGeometry),
        geometry: normalizedGeometry
      } satisfies BuildingRecord;

      if (!hasValidExtrusionHeight(building)) {
        return [];
      }

      return [building];
    });

    if (!viewport || options.includeOffViewportChunkBuildings) {
      return chunkBuildings;
    }

    return chunkBuildings.filter((building) => {
      const ring = building.geometry.coordinates[0] ?? [];

      return ring.some(([longitude, latitude]) => {
        return (
          longitude >= viewport.west &&
          longitude <= viewport.east &&
          latitude >= viewport.south &&
          latitude <= viewport.north
        );
      });
    });
  });

  console.info("Vyne runtime chunks loaded", {
    loadedChunkCount: chunkPayloads.length,
    chunkFeatureCounts: chunkPayloads.map(({ chunkId, payload }) => ({
      chunkId,
      featureCount: payload.features.length
    })),
    validExtrusionFeatureCount: buildings.length
  });

  return {
    sourceName: manifest.sourceName,
    sourceType: manifest.sourceType,
    loadingStrategy: "manifest-fetch" satisfies BuildingLoadingStrategy,
    buildings,
    queryBounds: viewport,
    heightSourceSummary: null,
    runtimeBasePath: basePath,
    runtimeManifestPath: manifestPath,
    loadedChunkIds: activeChunks.map((chunk) => chunk.id),
    loadedChunkCount: activeChunks.length,
    totalChunkCount: manifest.chunkCount
  };
}
