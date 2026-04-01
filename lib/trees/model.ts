import type { LngLat, ViewportBounds } from "@/lib/buildings/model";

export type SeasonMode = "leaf-on" | "leaf-off";
export type TreeCanopySourceType =
  | "local-canopy-json"
  | "chunked-canopy-json"
  | "toronto-canopy-normalized"
  | "future-lidar-canopy";

export type TreeCanopyGeometry =
  | {
      type: "Polygon";
      coordinates: LngLat[][];
    }
  | {
      type: "MultiPolygon";
      coordinates: LngLat[][][];
    };

export type TreeCanopyRecord = {
  id: string;
  heightMeters: number;
  geometry: TreeCanopyGeometry;
  representativePoint: {
    latitude: number;
    longitude: number;
  };
  leafOnTransmission: number;
  leafOffTransmission: number;
  sourceName?: string;
  sourceType?: TreeCanopySourceType;
};

export type TreeCanopyViewportSelection = {
  sourceName: TreeCanopyDataset["sourceName"];
  sourceType: TreeCanopyDataset["sourceType"];
  loadingStrategy: "disabled" | "local-full" | "chunked-viewport" | "manifest-fetch" | "future-tiled";
  trees: TreeCanopyRecord[];
  loadedTreeCount: number;
  runtimeBasePath?: string | null;
  runtimeManifestPath?: string | null;
  loadedChunkIds: string[];
  loadedChunkCount: number;
  totalChunkCount: number;
};

export type TreeCanopyDataset = {
  sourceName: string;
  sourceType: TreeCanopySourceType;
  trees: TreeCanopyRecord[];
};

export function intersectsTreeViewport(tree: TreeCanopyRecord, viewport: ViewportBounds) {
  const polygons =
    tree.geometry.type === "Polygon" ? [tree.geometry.coordinates] : tree.geometry.coordinates;

  return polygons.some((polygon) => {
    const ring = polygon[0] ?? [];

    return ring.some(([longitude, latitude]) => {
      return (
        longitude >= viewport.west &&
        longitude <= viewport.east &&
        latitude >= viewport.south &&
        latitude <= viewport.north
      );
    });
  });
}
