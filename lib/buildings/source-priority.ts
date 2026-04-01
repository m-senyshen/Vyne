import type { PropertyPoint } from "@/lib/map-config";
import type { ViewportBounds } from "@/lib/buildings/model";

export const TORONTO_PRIORITY_BOUNDS: ViewportBounds = {
  west: -79.6393,
  south: 43.5810,
  east: -79.1156,
  north: 43.8555
};

export type PreferredBuildingSource = "toronto" | "overture";

export function isPointInsideBounds(
  point: Pick<PropertyPoint, "longitude" | "latitude">,
  bounds: ViewportBounds
) {
  return (
    point.longitude >= bounds.west &&
    point.longitude <= bounds.east &&
    point.latitude >= bounds.south &&
    point.latitude <= bounds.north
  );
}

export function getPreferredBuildingSource(
  point: Pick<PropertyPoint, "longitude" | "latitude">
): PreferredBuildingSource {
  return isPointInsideBounds(point, TORONTO_PRIORITY_BOUNDS) ? "toronto" : "overture";
}

export function getBoundsAroundPoint(
  point: Pick<PropertyPoint, "longitude" | "latitude">,
  radiusMeters: number
): ViewportBounds {
  const latitudeDelta = radiusMeters / 111_320;
  const longitudeDelta =
    radiusMeters / (111_320 * Math.max(Math.cos((point.latitude * Math.PI) / 180), 0.2));

  return {
    west: point.longitude - longitudeDelta,
    south: point.latitude - latitudeDelta,
    east: point.longitude + longitudeDelta,
    north: point.latitude + latitudeDelta
  };
}
