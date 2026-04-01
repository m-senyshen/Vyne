export type BuildingLoaderMode = "auto" | "demo" | "real-manifest";

export const BUILDING_LOADER_MODE: BuildingLoaderMode =
  process.env.NEXT_PUBLIC_BUILDING_LOADER_MODE === "real-manifest"
    ? "real-manifest"
    : process.env.NEXT_PUBLIC_BUILDING_LOADER_MODE === "demo"
      ? "demo"
      : "auto";

export const BUILDING_RUNTIME_BASE_PATH =
  process.env.NEXT_PUBLIC_BUILDING_RUNTIME_BASE_PATH ?? "/data/toronto-3d-massing";

export const BUILDING_RUNTIME_FALLBACK_BASE_PATH = "/data/toronto-buildings";
