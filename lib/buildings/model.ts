export type LngLat = [number, number];

export type BuildingSourceType =
  | "local-neighborhood-json"
  | "chunked-geojson"
  | "vector-tile"
  | "pmtiles"
  | "local-citywide-processed"
  | "toronto-3d-massing-normalized"
  | "overture-bbox-query";

export type BuildingGeometry = {
  type: "Polygon";
  coordinates: LngLat[][];
};

export type BuildingRecord = {
  id: string;
  heightMeters: number;
  // The normalized footprint is reused both for MapLibre extrusions today and later
  // polygon/ray intersection work in a shadow engine.
  geometry: BuildingGeometry;
  center: {
    latitude: number;
    longitude: number;
  };
  sourceName?: string;
  sourceType?: BuildingSourceType;
  baseMeters?: number;
};

export type BuildingDataset = {
  sourceName: string;
  sourceType: NonNullable<BuildingRecord["sourceType"]>;
  buildings: BuildingRecord[];
};

export type BuildingLoadingStrategy =
  | "local-full"
  | "chunked-viewport"
  | "manifest-fetch"
  | "server-bbox-query"
  | "future-tiled";

export type ViewportBounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};

export function intersectsViewport(
  building: BuildingRecord,
  viewport: ViewportBounds
) {
  const ring = building.geometry.coordinates[0] ?? [];

  return ring.some(([longitude, latitude]) => {
    return (
      longitude >= viewport.west &&
      longitude <= viewport.east &&
      latitude >= viewport.south &&
      latitude <= viewport.north
    );
  });
}
