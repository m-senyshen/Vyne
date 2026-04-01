import type { BuildingRecord, LngLat } from "@/lib/buildings/model";
import type { PropertyPoint } from "@/lib/map-config";

export const MAX_OBSTRUCTION_DISTANCE_METERS = 250;
type GeometryLike = {
  type?: string;
  coordinates?: unknown;
};

type PointMeters = {
  x: number;
  y: number;
};

function toLocalMeters(referencePoint: PropertyPoint, coordinate: LngLat): PointMeters {
  const averageLatitudeRadians = (((referencePoint.latitude + coordinate[1]) / 2) * Math.PI) / 180;
  const metersPerLatitudeDegree = 111320;
  const metersPerLongitudeDegree = Math.max(111320 * Math.cos(averageLatitudeRadians), 1e-6);

  return {
    x: (coordinate[0] - referencePoint.longitude) * metersPerLongitudeDegree,
    y: (coordinate[1] - referencePoint.latitude) * metersPerLatitudeDegree
  };
}

function getGeometryRings(geometry: GeometryLike): LngLat[][] {
  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) {
    return Array.isArray(geometry.coordinates[0]) ? [geometry.coordinates[0] as LngLat[]] : [];
  }

  if (geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates
      .filter((polygon): polygon is LngLat[][] => Array.isArray(polygon) && Array.isArray(polygon[0]))
      .map((polygon) => polygon[0]);
  }

  return [];
}

function getDistancePointToSegmentMeters(point: PointMeters, start: PointMeters, end: PointMeters) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const segmentLengthSquared = deltaX * deltaX + deltaY * deltaY;

  if (segmentLengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }

  const projectedT = Math.max(
    0,
    Math.min(1, ((point.x - start.x) * deltaX + (point.y - start.y) * deltaY) / segmentLengthSquared)
  );
  const projectedPoint = {
    x: start.x + projectedT * deltaX,
    y: start.y + projectedT * deltaY
  };

  return Math.hypot(point.x - projectedPoint.x, point.y - projectedPoint.y);
}

function isPointInsideRing(point: PointMeters, ring: PointMeters[]) {
  let inside = false;

  for (let index = 0, previousIndex = ring.length - 1; index < ring.length; previousIndex = index, index += 1) {
    const current = ring[index];
    const previous = ring[previousIndex];

    const intersects =
      current.y > point.y !== previous.y > point.y &&
      point.x <
        ((previous.x - current.x) * (point.y - current.y)) / (previous.y - current.y + Number.EPSILON) +
          current.x;

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

export function getRayIntersectionDistanceMeters(
  point: PropertyPoint,
  geometry: GeometryLike,
  sunAzimuthDegrees: number
) {
  const rayDirection = {
    x: Math.sin((sunAzimuthDegrees * Math.PI) / 180),
    y: Math.cos((sunAzimuthDegrees * Math.PI) / 180)
  };
  let nearestDistanceMeters: number | null = null;

  for (const ring of getGeometryRings(geometry)) {
    const localRing = ring.map((coordinate) => toLocalMeters(point, coordinate));

    if (localRing.length < 4) {
      continue;
    }

    if (isPointInsideRing({ x: 0, y: 0 }, localRing)) {
      return 0;
    }

    for (let index = 0; index < localRing.length - 1; index += 1) {
      const start = localRing[index];
      const end = localRing[index + 1];
      const segmentVector = {
        x: end.x - start.x,
        y: end.y - start.y
      };
      const crossProduct =
        rayDirection.x * segmentVector.y - rayDirection.y * segmentVector.x;

      if (Math.abs(crossProduct) < 1e-9) {
        continue;
      }

      const startVector = {
        x: start.x,
        y: start.y
      };
      const rayDistance =
        (startVector.x * segmentVector.y - startVector.y * segmentVector.x) / crossProduct;
      const segmentDistance =
        (startVector.x * rayDirection.y - startVector.y * rayDirection.x) / crossProduct;

      if (rayDistance < 0 || segmentDistance < 0 || segmentDistance > 1) {
        continue;
      }

      if (nearestDistanceMeters === null || rayDistance < nearestDistanceMeters) {
        nearestDistanceMeters = rayDistance;
      }
    }
  }

  return nearestDistanceMeters;
}

export function getGeometryFootprintDistanceMeters(point: PropertyPoint, geometry: GeometryLike) {
  const pointMeters = { x: 0, y: 0 };
  let nearestDistanceMeters: number | null = null;

  for (const ring of getGeometryRings(geometry)) {
    const localRing = ring.map((coordinate) => toLocalMeters(point, coordinate));

    if (localRing.length < 4) {
      continue;
    }

    if (isPointInsideRing(pointMeters, localRing)) {
      return 0;
    }

    for (let index = 0; index < localRing.length - 1; index += 1) {
      const distanceMeters = getDistancePointToSegmentMeters(
        pointMeters,
        localRing[index],
        localRing[index + 1]
      );

      if (nearestDistanceMeters === null || distanceMeters < nearestDistanceMeters) {
        nearestDistanceMeters = distanceMeters;
      }
    }
  }

  return nearestDistanceMeters ?? Number.POSITIVE_INFINITY;
}

export function getFootprintDistanceMeters(point: PropertyPoint, building: BuildingRecord) {
  return getGeometryFootprintDistanceMeters(point, building.geometry);
}

export function getCandidateBuildingsForSun(
  point: PropertyPoint,
  buildings: BuildingRecord[],
  maxDistanceMeters = MAX_OBSTRUCTION_DISTANCE_METERS
) {
  return buildings.filter((building) => {
    return getFootprintDistanceMeters(point, building) <= maxDistanceMeters;
  });
}

export function getBlockingBuildingsForSun(options: {
  point: PropertyPoint;
  buildings: BuildingRecord[];
  sunAzimuthDegrees: number;
  sunAltitudeDegrees: number;
  maxDistanceMeters?: number;
}) {
  const candidateBuildings = getCandidateBuildingsForSun(
    options.point,
    options.buildings,
    options.maxDistanceMeters
  );
  const blockingBuildings = candidateBuildings
    .map((building) => {
      const intersectionDistanceMeters = getRayIntersectionDistanceMeters(
        options.point,
        building.geometry,
        options.sunAzimuthDegrees
      );

      if (
        intersectionDistanceMeters === null ||
        intersectionDistanceMeters > (options.maxDistanceMeters ?? MAX_OBSTRUCTION_DISTANCE_METERS)
      ) {
        return null;
      }

      const blockingAngleDegrees =
        (Math.atan2(building.heightMeters, Math.max(intersectionDistanceMeters, 0.5)) * 180) / Math.PI;

      if (blockingAngleDegrees < options.sunAltitudeDegrees) {
        return null;
      }

      return {
        building,
        intersectionDistanceMeters
      };
    })
    .filter(
      (
        candidate
      ): candidate is {
        building: BuildingRecord;
        intersectionDistanceMeters: number;
      } => candidate !== null
    )
    .sort((first, second) => first.intersectionDistanceMeters - second.intersectionDistanceMeters)
    .map((candidate) => candidate.building);

  return {
    candidateBuildings,
    blockingBuildings
  };
}
