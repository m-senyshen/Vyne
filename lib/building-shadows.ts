import type { BuildingRecord, LngLat } from "@/lib/buildings/model";

export const MAX_SHADOW_LENGTH_METERS = 220;

export type ShadowComputationResult = {
  featureCollection: {
    type: "FeatureCollection";
    features: Array<{
      type: "Feature";
      geometry: {
        type: "MultiPolygon";
        coordinates: LngLat[][][];
      };
      properties: {
        buildingCount: number;
      };
    }>;
  };
  shadowFeatureCount: number;
  shadowPolygonCount: number;
  shadowsDisabledReason: string | null;
};

function getOffsetPoint(point: LngLat, bearingDegrees: number, distanceMeters: number): LngLat {
  const bearingRadians = (bearingDegrees * Math.PI) / 180;
  const deltaNorthMeters = Math.cos(bearingRadians) * distanceMeters;
  const deltaEastMeters = Math.sin(bearingRadians) * distanceMeters;
  const latitudeRadians = (point[1] * Math.PI) / 180;
  const metersPerLatitudeDegree = 111320;
  const metersPerLongitudeDegree = Math.max(111320 * Math.cos(latitudeRadians), 1e-6);

  // This local offset approximation is stable and accurate enough for neighborhood-scale Toronto
  // shadows without introducing a heavier geometry engine yet.
  return [
    point[0] + deltaEastMeters / metersPerLongitudeDegree,
    point[1] + deltaNorthMeters / metersPerLatitudeDegree
  ];
}

function toShadowPolygons(ring: LngLat[], shadowBearingDegrees: number, shadowLengthMeters: number) {
  const projectedRing = ring.map((point) => {
    return getOffsetPoint(point, shadowBearingDegrees, shadowLengthMeters);
  });
  const polygons: LngLat[][][] = [[projectedRing]];

  for (let index = 0; index < ring.length - 1; index += 1) {
    const startPoint = ring[index];
    const endPoint = ring[index + 1];
    const projectedStartPoint = projectedRing[index];
    const projectedEndPoint = projectedRing[index + 1];

    polygons.push([
      [
        startPoint,
        endPoint,
        projectedEndPoint,
        projectedStartPoint,
        startPoint
      ]
    ]);
  }

  return polygons;
}

export function buildShadowFeatureCollection(options: {
  buildings: BuildingRecord[];
  sunAltitudeDegrees: number;
  sunAzimuthDegrees: number;
  enabled: boolean;
}): ShadowComputationResult {
  if (!options.enabled) {
    return {
      featureCollection: {
        type: "FeatureCollection",
        features: []
      },
      shadowFeatureCount: 0,
      shadowPolygonCount: 0,
      shadowsDisabledReason: "Shadows toggled off"
    };
  }

  if (options.sunAltitudeDegrees <= 0) {
    return {
      featureCollection: {
        type: "FeatureCollection",
        features: []
      },
      shadowFeatureCount: 0,
      shadowPolygonCount: 0,
      shadowsDisabledReason: "Sun below horizon"
    };
  }

  const safeAltitudeDegrees = Math.max(options.sunAltitudeDegrees, 5);
  const shadowBearingDegrees = (options.sunAzimuthDegrees + 180) % 360;
  const combinedPolygons: LngLat[][][] = [];
  let shadowPolygonCount = 0;
  let contributingBuildingCount = 0;

  for (const building of options.buildings) {
    const verticalExtentMeters = Math.max(
      0,
      building.heightMeters - Math.max(0, building.baseMeters ?? 0)
    );

    if (verticalExtentMeters <= 0) {
      continue;
    }

    const shadowLengthMeters = Math.min(
      verticalExtentMeters / Math.tan((safeAltitudeDegrees * Math.PI) / 180),
      MAX_SHADOW_LENGTH_METERS
    );

    if (!Number.isFinite(shadowLengthMeters) || shadowLengthMeters <= 0.5) {
      continue;
    }

    const ring = building.geometry.coordinates[0] ?? [];

    if (ring.length < 4) {
      continue;
    }

    const polygons = toShadowPolygons(ring, shadowBearingDegrees, shadowLengthMeters);
    shadowPolygonCount += polygons.length;
    contributingBuildingCount += 1;
    combinedPolygons.push(...polygons);
  }

  const features: ShadowComputationResult["featureCollection"]["features"] =
    combinedPolygons.length > 0
      ? [
          {
            type: "Feature",
            geometry: {
              type: "MultiPolygon",
              coordinates: combinedPolygons
            },
            properties: {
              buildingCount: contributingBuildingCount
            }
          }
        ]
      : [];

  return {
    featureCollection: {
      type: "FeatureCollection",
      features
    },
    shadowFeatureCount: features.length,
    shadowPolygonCount,
    shadowsDisabledReason: null
  };
}
