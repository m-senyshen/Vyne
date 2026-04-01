import { torontoTreeCanopyDataset } from "@/data/toronto-tree-canopy";
import type { ViewportBounds } from "@/lib/buildings/model";
import {
  intersectsTreeViewport,
  type TreeCanopyDataset,
  type TreeCanopyRecord,
  type TreeCanopyViewportSelection
} from "@/lib/trees/model";

export function loadTreeCanopyDataset(): TreeCanopyDataset {
  return torontoTreeCanopyDataset;
}

export function getEmptyTreeCanopySelection(): TreeCanopyViewportSelection {
  return {
    sourceName: "tree-canopy-disabled",
    sourceType: "local-canopy-json",
    loadingStrategy: "disabled",
    trees: [],
    loadedTreeCount: 0,
    runtimeBasePath: null,
    runtimeManifestPath: null,
    loadedChunkIds: [],
    loadedChunkCount: 0,
    totalChunkCount: 0
  };
}

export function getTreesForViewport(viewport: ViewportBounds | null = null): TreeCanopyRecord[] {
  return getTreeCanopySelectionForViewport(viewport).trees;
}

export function getTreeCanopySelectionForViewport(
  viewport: ViewportBounds | null = null
): TreeCanopyViewportSelection {
  const trees =
    viewport === null
      ? torontoTreeCanopyDataset.trees
      : torontoTreeCanopyDataset.trees.filter((tree) => intersectsTreeViewport(tree, viewport));

  return {
    sourceName: torontoTreeCanopyDataset.sourceName,
    sourceType: torontoTreeCanopyDataset.sourceType,
    loadingStrategy: "chunked-viewport",
    trees,
    loadedTreeCount: trees.length,
    runtimeBasePath: null,
    runtimeManifestPath: null,
    loadedChunkIds: viewport ? ["local-canopy-sample"] : ["local-canopy-sample"],
    loadedChunkCount: 1,
    totalChunkCount: 1
  };
}
