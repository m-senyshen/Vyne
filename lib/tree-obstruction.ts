import { getGeometryFootprintDistanceMeters, getRayIntersectionDistanceMeters, MAX_OBSTRUCTION_DISTANCE_METERS } from "@/lib/building-obstruction";
import type { PropertyPoint } from "@/lib/map-config";
import type { SeasonMode, TreeCanopyRecord } from "@/lib/trees/model";

export const TREE_FILTER_THRESHOLD = 0.18;

export function getTreeTransmissionForSeason(tree: TreeCanopyRecord, seasonMode: SeasonMode) {
  return seasonMode === "leaf-on" ? tree.leafOnTransmission : tree.leafOffTransmission;
}

export function getNearbyTrees(
  point: PropertyPoint,
  trees: TreeCanopyRecord[],
  maxDistanceMeters = MAX_OBSTRUCTION_DISTANCE_METERS
) {
  return trees.filter((tree) => {
    return getGeometryFootprintDistanceMeters(point, tree.geometry) <= maxDistanceMeters;
  });
}

export function getTreeFilteringForSun(options: {
  point: PropertyPoint;
  trees: TreeCanopyRecord[];
  sunAzimuthDegrees: number;
  sunAltitudeDegrees: number;
  seasonMode: SeasonMode;
  maxDistanceMeters?: number;
}) {
  const candidateTrees = getNearbyTrees(
    options.point,
    options.trees,
    options.maxDistanceMeters
  );
  const intersectingTrees = candidateTrees
    .map((tree) => {
      const intersectionDistanceMeters = getRayIntersectionDistanceMeters(
        options.point,
        tree.geometry,
        options.sunAzimuthDegrees
      );

      if (
        intersectionDistanceMeters === null ||
        intersectionDistanceMeters > (options.maxDistanceMeters ?? MAX_OBSTRUCTION_DISTANCE_METERS)
      ) {
        return null;
      }

      const canopyAngleDegrees =
        (Math.atan2(tree.heightMeters, Math.max(intersectionDistanceMeters, 0.5)) * 180) / Math.PI;

      if (canopyAngleDegrees < options.sunAltitudeDegrees) {
        return null;
      }

      return {
        tree,
        transmission: getTreeTransmissionForSeason(tree, options.seasonMode)
      };
    })
    .filter(
      (
        candidate
      ): candidate is {
        tree: TreeCanopyRecord;
        transmission: number;
      } => candidate !== null
    );

  const combinedTransmission = intersectingTrees.reduce((product, candidate) => {
    return product * candidate.transmission;
  }, 1);
  const attenuation = 1 - combinedTransmission;

  return {
    candidateTrees,
    intersectingTrees: intersectingTrees.map((candidate) => candidate.tree),
    combinedTransmission,
    attenuation,
    isFiltered: intersectingTrees.length > 0 && attenuation >= TREE_FILTER_THRESHOLD
  };
}
