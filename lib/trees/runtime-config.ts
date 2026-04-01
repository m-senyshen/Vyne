export type TreeCanopyLoaderMode = "auto" | "demo" | "real-manifest";

export const TREE_CANOPY_ENABLED = process.env.NEXT_PUBLIC_TREE_CANOPY_ENABLED === "true";

export const TREE_CANOPY_LOADER_MODE: TreeCanopyLoaderMode =
  process.env.NEXT_PUBLIC_TREE_CANOPY_LOADER_MODE === "real-manifest"
    ? "real-manifest"
    : process.env.NEXT_PUBLIC_TREE_CANOPY_LOADER_MODE === "demo"
      ? "demo"
      : "auto";

export const TREE_CANOPY_RUNTIME_BASE_PATH =
  process.env.NEXT_PUBLIC_TREE_CANOPY_RUNTIME_BASE_PATH ?? "/data/toronto-canopy";

export const TREE_CANOPY_RUNTIME_FALLBACK_BASE_PATH = "/data/toronto-tree-canopy";
