import type { LngLat } from "@/lib/buildings/model";
import type { TreeCanopyRecord } from "@/lib/trees/model";

type PointMeters = {
  x: number;
  y: number;
};

function toLocalMeters(referenceLatitude: number, coordinate: LngLat): PointMeters {
  const averageLatitudeRadians = (((referenceLatitude + coordinate[1]) / 2) * Math.PI) / 180;
  const metersPerLatitudeDegree = 111320;
  const metersPerLongitudeDegree = Math.max(111320 * Math.cos(averageLatitudeRadians), 1e-6);

  return {
    x: coordinate[0] * metersPerLongitudeDegree,
    y: coordinate[1] * metersPerLatitudeDegree
  };
}

function getPolygonOuterRings(tree: TreeCanopyRecord): LngLat[][] {
  return tree.geometry.type === "Polygon"
    ? [tree.geometry.coordinates[0] ?? []]
    : tree.geometry.coordinates.map((polygon) => polygon[0] ?? []);
}

function getRingAreaSquareMeters(ring: LngLat[]) {
  if (ring.length < 4) {
    return 0;
  }

  const referenceLatitude = ring.reduce((sum, coordinate) => sum + coordinate[1], 0) / ring.length;
  const localRing = ring.map((coordinate) => toLocalMeters(referenceLatitude, coordinate));
  let doubledArea = 0;

  for (let index = 0; index < localRing.length - 1; index += 1) {
    const current = localRing[index];
    const next = localRing[index + 1];
    doubledArea += current.x * next.y - next.x * current.y;
  }

  return Math.abs(doubledArea) / 2;
}

function getLargestRing(tree: TreeCanopyRecord) {
  return getPolygonOuterRings(tree).reduce(
    (largest, ring) => {
      const areaSquareMeters = getRingAreaSquareMeters(ring);

      if (areaSquareMeters > largest.areaSquareMeters) {
        return {
          ring,
          areaSquareMeters
        };
      }

      return largest;
    },
    {
      ring: [] as LngLat[],
      areaSquareMeters: 0
    }
  );
}

export function getTreeVisualPlacement(tree: TreeCanopyRecord) {
  const { areaSquareMeters } = getLargestRing(tree);
  const canopyAreaSquareMeters = Math.max(areaSquareMeters, 40);
  const crownRadiusMeters = Math.sqrt(canopyAreaSquareMeters / Math.PI);
  const crownScale = Math.min(Math.max(crownRadiusMeters / 3.2, 0.9), 2.4);

  // The canopy polygons still drive the sunlight math. This helper is only for a lightweight
  // presentation layer that places one crown marker per canopy record.
  return {
    longitude: tree.representativePoint.longitude,
    latitude: tree.representativePoint.latitude,
    canopyAreaSquareMeters,
    crownRadiusMeters,
    crownScale
  };
}
