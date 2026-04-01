import {
  TREE_CANOPY_RUNTIME_BASE_PATH,
  TREE_CANOPY_RUNTIME_FALLBACK_BASE_PATH
} from "@/lib/trees/runtime-config";
import type {
  TreeCanopyDataset,
  TreeCanopyGeometry,
  TreeCanopyRecord,
  TreeCanopyViewportSelection
} from "@/lib/trees/model";
import type { ViewportBounds } from "@/lib/buildings/model";

type RuntimeCanopyChunk = {
  id: string;
  file: string;
  relativePath: string;
  bounds: ViewportBounds;
  featureCount: number;
};

type RuntimeCanopyManifest = {
  sourceName: string;
  sourceType: TreeCanopyDataset["sourceType"];
  totalFeatureCount: number;
  chunkCount: number;
  chunks: RuntimeCanopyChunk[];
};

type RuntimeCanopyChunkFile = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: TreeCanopyGeometry;
    properties: {
      id: string;
      heightMeters: number;
      leafOnTransmission: number;
      leafOffTransmission: number;
      representativePoint: {
        latitude: number;
        longitude: number;
      };
    };
  }>;
};

function boundsIntersect(first: ViewportBounds, second: ViewportBounds) {
  return !(
    first.east < second.west ||
    first.west > second.east ||
    first.north < second.south ||
    first.south > second.north
  );
}

async function fetchManifestAtBasePath(basePath: string) {
  const manifestPath = `${basePath}/manifest/toronto-canopy.chunk-manifest.json`;
  const response = await fetch(manifestPath);

  if (!response.ok) {
    throw new Error(`Failed to load canopy manifest from ${basePath}: ${response.status}`);
  }

  return {
    manifest: (await response.json()) as RuntimeCanopyManifest,
    basePath,
    manifestPath
  };
}

export async function fetchRuntimeCanopyManifest() {
  try {
    return await fetchManifestAtBasePath(TREE_CANOPY_RUNTIME_BASE_PATH);
  } catch (primaryError) {
    if (TREE_CANOPY_RUNTIME_BASE_PATH === TREE_CANOPY_RUNTIME_FALLBACK_BASE_PATH) {
      throw primaryError;
    }

    console.warn("Vyne primary canopy runtime manifest path unavailable, trying fallback path.", {
      primaryBasePath: TREE_CANOPY_RUNTIME_BASE_PATH,
      fallbackBasePath: TREE_CANOPY_RUNTIME_FALLBACK_BASE_PATH,
      error: primaryError
    });

    return fetchManifestAtBasePath(TREE_CANOPY_RUNTIME_FALLBACK_BASE_PATH);
  }
}

export async function fetchRuntimeTreeCanopySelection(options: {
  viewport: ViewportBounds | null;
}): Promise<TreeCanopyViewportSelection> {
  const { manifest, basePath, manifestPath } = await fetchRuntimeCanopyManifest();
  const viewport = options.viewport;
  const activeChunks =
    viewport === null
      ? manifest.chunks
      : manifest.chunks.filter((chunk) => boundsIntersect(chunk.bounds, viewport));

  const chunkPayloads = await Promise.all(
    activeChunks.map(async (chunk) => {
      const response = await fetch(`${basePath}/chunks/${chunk.file}`);

      if (!response.ok) {
        throw new Error(`Failed to load canopy chunk ${chunk.id}: ${response.status}`);
      }

      return {
        chunkId: chunk.id,
        payload: (await response.json()) as RuntimeCanopyChunkFile
      };
    })
  );

  const trees = chunkPayloads.flatMap(({ payload }) => {
    return payload.features.flatMap((feature) => {
      const properties = feature.properties;
      const heightMeters = Number(properties.heightMeters);
      const leafOnTransmission = Number(properties.leafOnTransmission);
      const leafOffTransmission = Number(properties.leafOffTransmission);

      if (
        !Number.isFinite(heightMeters) ||
        heightMeters <= 0 ||
        !Number.isFinite(leafOnTransmission) ||
        !Number.isFinite(leafOffTransmission)
      ) {
        return [];
      }

      return [
        {
          id: String(properties.id),
          heightMeters,
          geometry: feature.geometry,
          representativePoint: properties.representativePoint,
          leafOnTransmission,
          leafOffTransmission,
          sourceName: manifest.sourceName,
          sourceType: manifest.sourceType
        } satisfies TreeCanopyRecord
      ];
    });
  });

  return {
    sourceName: manifest.sourceName,
    sourceType: manifest.sourceType,
    loadingStrategy: "manifest-fetch",
    trees,
    loadedTreeCount: trees.length,
    runtimeBasePath: basePath,
    runtimeManifestPath: manifestPath,
    loadedChunkIds: activeChunks.map((chunk) => chunk.id),
    loadedChunkCount: activeChunks.length,
    totalChunkCount: manifest.chunkCount
  };
}
