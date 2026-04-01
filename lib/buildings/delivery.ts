export type BuildingRuntimeDeliveryFormat =
  | "chunked-geojson-manifest"
  | "vector-tiles"
  | "pmtiles";

export const ACTIVE_BUILDING_RUNTIME_DELIVERY_FORMAT: BuildingRuntimeDeliveryFormat =
  "chunked-geojson-manifest";

// The current app keeps MapLibre stable by using a manifest plus viewport-matched chunk files.
// The same normalized building schema is intended to survive later migration to vector tiles or
// PMTiles so 3D extrusion, obstruction checks, and future shadow logic can share one data model.
