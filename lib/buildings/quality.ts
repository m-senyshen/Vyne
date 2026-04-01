import type { BuildingGeometry, BuildingRecord, LngLat } from "@/lib/buildings/model";

export type BuildingHeightStats = {
  validBuildingCount: number;
  minHeightMeters: number;
  maxHeightMeters: number;
  averageHeightMeters: number;
};

function isFiniteCoordinate(point: LngLat) {
  return Number.isFinite(point[0]) && Number.isFinite(point[1]);
}

function closeRingIfNeeded(ring: LngLat[]) {
  if (ring.length === 0) {
    return ring;
  }

  const firstPoint = ring[0];
  const lastPoint = ring[ring.length - 1];

  if (firstPoint[0] === lastPoint[0] && firstPoint[1] === lastPoint[1]) {
    return ring;
  }

  return [...ring, firstPoint];
}

export function normalizePolygonGeometry(geometry: {
  type?: string;
  coordinates?: unknown;
}): BuildingGeometry | null {
  if (geometry.type !== "Polygon" || !Array.isArray(geometry.coordinates)) {
    return null;
  }

  const outerRing = geometry.coordinates[0];

  if (!Array.isArray(outerRing)) {
    return null;
  }

  const normalizedRing = outerRing
    .filter((point): point is LngLat => {
      return (
        Array.isArray(point) &&
        point.length >= 2 &&
        typeof point[0] === "number" &&
        typeof point[1] === "number"
      );
    })
    .map((point) => [point[0], point[1]] satisfies LngLat)
    .filter(isFiniteCoordinate);

  const closedRing = closeRingIfNeeded(normalizedRing);

  if (closedRing.length < 4) {
    return null;
  }

  return {
    type: "Polygon",
    coordinates: [closedRing]
  };
}

export function hasValidExtrusionHeight(building: Pick<BuildingRecord, "heightMeters">) {
  return Number.isFinite(building.heightMeters) && building.heightMeters > 0;
}

export function summarizeBuildingHeights(
  buildings: Array<Pick<BuildingRecord, "heightMeters">>
): BuildingHeightStats {
  let validBuildingCount = 0;
  let minHeightMeters = 0;
  let maxHeightMeters = 0;
  let totalHeightMeters = 0;

  for (const building of buildings) {
    const heightMeters = building.heightMeters;

    if (!Number.isFinite(heightMeters) || heightMeters <= 0) {
      continue;
    }

    if (validBuildingCount === 0) {
      minHeightMeters = heightMeters;
      maxHeightMeters = heightMeters;
    } else {
      if (heightMeters < minHeightMeters) {
        minHeightMeters = heightMeters;
      }

      if (heightMeters > maxHeightMeters) {
        maxHeightMeters = heightMeters;
      }
    }

    validBuildingCount += 1;
    totalHeightMeters += heightMeters;
  }

  if (validBuildingCount === 0) {
    return {
      validBuildingCount: 0,
      minHeightMeters: 0,
      maxHeightMeters: 0,
      averageHeightMeters: 0
    };
  }

  return {
    validBuildingCount,
    minHeightMeters,
    maxHeightMeters,
    averageHeightMeters: totalHeightMeters / validBuildingCount
  };
}
