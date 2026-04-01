import type { PropertyPoint } from "@/lib/map-config";
import type { BuildingViewportSelection } from "@/lib/buildings/loaders";
import { OVERTURE_AOI_RADIUS_METERS } from "@/lib/buildings/overture-config";
import { getBoundsAroundPoint } from "@/lib/buildings/source-priority";

export async function fetchOvertureBuildingSelection(options: {
  centerPoint: Pick<PropertyPoint, "latitude" | "longitude">;
  radiusMeters?: number;
}): Promise<BuildingViewportSelection> {
  const radiusMeters = options.radiusMeters ?? OVERTURE_AOI_RADIUS_METERS;
  const queryBounds = getBoundsAroundPoint(options.centerPoint, radiusMeters);
  const searchParams = new URLSearchParams({
    west: String(queryBounds.west),
    south: String(queryBounds.south),
    east: String(queryBounds.east),
    north: String(queryBounds.north),
    centerLat: String(options.centerPoint.latitude),
    centerLng: String(options.centerPoint.longitude),
    radiusMeters: String(radiusMeters)
  });
  const response = await fetch(`/api/buildings/overture?${searchParams.toString()}`);

  if (!response.ok) {
    const errorPayload = (await response.json().catch(() => null)) as
      | {
          error?: string;
          errorKind?: string;
        }
      | null;
    const detailSuffix = errorPayload?.error ? ` - ${errorPayload.error}` : "";
    const kindPrefix = errorPayload?.errorKind ? `${errorPayload.errorKind}: ` : "";
    throw new Error(`Overture building query failed: ${response.status} - ${kindPrefix}${detailSuffix}`.trim());
  }

  return (await response.json()) as BuildingViewportSelection;
}
