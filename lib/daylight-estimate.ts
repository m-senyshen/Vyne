import type { PropertyPoint } from "@/lib/map-config";
import { buildLocalTimestamp } from "@/lib/date-time";
import { getBuildingsForViewport, loadBuildingDataset } from "@/lib/buildings/loaders";
import type { BuildingRecord } from "@/lib/buildings/model";
import { getBlockingBuildingsForSun, getCandidateBuildingsForSun } from "@/lib/building-obstruction";
import { loadTreeCanopyDataset } from "@/lib/trees/loaders";
import type { SeasonMode, TreeCanopyRecord } from "@/lib/trees/model";
import { getNearbyTrees, getTreeFilteringForSun } from "@/lib/tree-obstruction";
import { getSunPositionForDate } from "@/lib/sun-position";

export const SAMPLE_INTERVAL_MINUTES = 30;
const MINUTES_PER_DAY = 24 * 60;

export type DaylightEstimate = {
  daylightHours: number;
  directSunHours: number;
  filteredSunHours: number;
  obstructedDaylightHours: number;
  sunlightScore: number;
  qualitativeLabel: "Low" | "Medium" | "High";
  sampleCount: number;
  buildingsConsidered: number;
  treesConsidered: number;
  currentMomentStatus: DaySampleStatus;
};

export type DaySampleStatus =
  | "Sun below horizon"
  | "Sun likely obstructed"
  | "Sun filtered by trees"
  | "Direct sun likely";

export type DaySample = {
  minutes: number;
  time: string;
  status: DaySampleStatus;
  lightTransmission: number;
};

function getQualitativeLabel(score: number): DaylightEstimate["qualitativeLabel"] {
  if (score < 35) {
    return "Low";
  }

  if (score < 65) {
    return "Medium";
  }

  return "High";
}

export function calculateDaylightEstimate(
  point: PropertyPoint,
  selectedDate: string,
  selectedTime: string,
  buildings: BuildingRecord[] = loadBuildingDataset().buildings,
  trees: TreeCanopyRecord[] = loadTreeCanopyDataset().trees,
  seasonMode: SeasonMode = "leaf-on"
): DaylightEstimate {
  const nearbyBuildings = getNearbyBuildings(point, buildings);
  const nearbyTrees = getNearbyTrees(point, trees);
  const samples = getDaySamples(point, selectedDate, nearbyBuildings, nearbyTrees, seasonMode);
  let daylightSamples = 0;
  let directSunSamples = 0;
  let filteredSunSamples = 0;
  let weightedSunlightSamples = 0;

  for (const sample of samples) {
    if (sample.status !== "Sun below horizon") {
      daylightSamples += 1;
    }

    if (sample.status === "Direct sun likely") {
      directSunSamples += 1;
    }

    if (sample.status === "Sun filtered by trees") {
      filteredSunSamples += 1;
    }

    weightedSunlightSamples += sample.lightTransmission;
  }

  const daylightHours = (daylightSamples * SAMPLE_INTERVAL_MINUTES) / 60;
  const directSunHours = (directSunSamples * SAMPLE_INTERVAL_MINUTES) / 60;
  const filteredSunHours = (filteredSunSamples * SAMPLE_INTERVAL_MINUTES) / 60;
  const obstructedDaylightHours = Math.max(0, daylightHours - directSunHours - filteredSunHours);
  const sunlightScore = Math.round((weightedSunlightSamples / samples.length) * 100);
  const currentMomentDate = new Date(buildLocalTimestamp(selectedDate, selectedTime));
  const currentMomentSun = getSunPositionForDate(currentMomentDate, point);
  const currentMomentBlockingBuildings = currentMomentSun.isAboveHorizon
    ? getBlockingBuildingsForSun({
        point,
        buildings: nearbyBuildings,
        sunAzimuthDegrees: currentMomentSun.azimuthDegrees,
        sunAltitudeDegrees: currentMomentSun.altitudeDegrees
      }).blockingBuildings
    : [];
  const currentMomentTreeImpact = currentMomentSun.isAboveHorizon && currentMomentBlockingBuildings.length === 0
    ? getTreeFilteringForSun({
        point,
        trees: nearbyTrees,
        sunAzimuthDegrees: currentMomentSun.azimuthDegrees,
        sunAltitudeDegrees: currentMomentSun.altitudeDegrees,
        seasonMode
      })
    : null;
  const currentMomentStatus = !currentMomentSun.isAboveHorizon
    ? "Sun below horizon"
    : currentMomentBlockingBuildings.length > 0
      ? "Sun likely obstructed"
      : currentMomentTreeImpact?.isFiltered
        ? "Sun filtered by trees"
        : "Direct sun likely";

  return {
    daylightHours,
    directSunHours,
    filteredSunHours,
    obstructedDaylightHours,
    sunlightScore,
    qualitativeLabel: getQualitativeLabel(sunlightScore),
    sampleCount: samples.length,
    buildingsConsidered: nearbyBuildings.length,
    treesConsidered: nearbyTrees.length,
    currentMomentStatus
  };
}

export function getDaySamples(
  point: PropertyPoint,
  selectedDate: string,
  buildings: BuildingRecord[] = loadBuildingDataset().buildings,
  trees: TreeCanopyRecord[] = loadTreeCanopyDataset().trees,
  seasonMode: SeasonMode = "leaf-on"
): DaySample[] {
  const nearbyBuildings = getNearbyBuildings(point, buildings);
  const nearbyTrees = getNearbyTrees(point, trees);
  const samples: DaySample[] = [];

  // Sample the day at a regular interval so the chart and summary numbers are driven by the
  // exact same footprint-based obstruction logic.
  for (let minutes = 0; minutes < MINUTES_PER_DAY; minutes += SAMPLE_INTERVAL_MINUTES) {
    const hours = Math.floor(minutes / 60);
    const remainderMinutes = minutes % 60;
    const time = `${String(hours).padStart(2, "0")}:${String(remainderMinutes).padStart(2, "0")}`;
    const timestamp = new Date(buildLocalTimestamp(selectedDate, time));
    const sunPosition = getSunPositionForDate(timestamp, point);

    if (!sunPosition.isAboveHorizon) {
      samples.push({
        minutes,
        time,
        status: "Sun below horizon",
        lightTransmission: 0
      });
      continue;
    }

    const blockingBuildings = getBlockingBuildingsForSun({
      point,
      buildings: nearbyBuildings,
      sunAzimuthDegrees: sunPosition.azimuthDegrees,
      sunAltitudeDegrees: sunPosition.altitudeDegrees
    }).blockingBuildings;
    const treeImpact =
      blockingBuildings.length === 0
        ? getTreeFilteringForSun({
            point,
            trees: nearbyTrees,
            sunAzimuthDegrees: sunPosition.azimuthDegrees,
            sunAltitudeDegrees: sunPosition.altitudeDegrees,
            seasonMode
          })
        : null;

    samples.push({
      minutes,
      time,
      status:
        blockingBuildings.length > 0
          ? "Sun likely obstructed"
          : treeImpact?.isFiltered
            ? "Sun filtered by trees"
            : "Direct sun likely",
      lightTransmission:
        blockingBuildings.length > 0 ? 0 : treeImpact?.isFiltered ? treeImpact.combinedTransmission : 1
    });
  }

  return samples;
}

export function getNearbyBuildings(
  point: PropertyPoint,
  buildings: BuildingRecord[] = getBuildingsForViewport()
) {
  return getCandidateBuildingsForSun(point, buildings);
}

export function getCurrentMomentBlockingBuildings(
  point: PropertyPoint,
  selectedDate: string,
  selectedTime: string,
  buildings: BuildingRecord[] = loadBuildingDataset().buildings
) {
  const nearbyBuildings = getNearbyBuildings(point, buildings);
  const currentMomentDate = new Date(buildLocalTimestamp(selectedDate, selectedTime));
  const currentMomentSun = getSunPositionForDate(currentMomentDate, point);

  if (!currentMomentSun.isAboveHorizon) {
    return [];
  }

  return getBlockingBuildingsForSun({
    point,
    buildings: nearbyBuildings,
    sunAzimuthDegrees: currentMomentSun.azimuthDegrees,
    sunAltitudeDegrees: currentMomentSun.altitudeDegrees
  }).blockingBuildings;
}

export function getCurrentMomentTreeFiltering(
  point: PropertyPoint,
  selectedDate: string,
  selectedTime: string,
  trees: TreeCanopyRecord[] = loadTreeCanopyDataset().trees,
  seasonMode: SeasonMode = "leaf-on"
) {
  const nearbyTrees = getNearbyTrees(point, trees);
  const currentMomentDate = new Date(buildLocalTimestamp(selectedDate, selectedTime));
  const currentMomentSun = getSunPositionForDate(currentMomentDate, point);

  if (!currentMomentSun.isAboveHorizon) {
    return {
      candidateTrees: nearbyTrees,
      intersectingTrees: [],
      combinedTransmission: 0,
      attenuation: 0,
      isFiltered: false
    };
  }

  return getTreeFilteringForSun({
    point,
    trees: nearbyTrees,
    sunAzimuthDegrees: currentMomentSun.azimuthDegrees,
    sunAltitudeDegrees: currentMomentSun.altitudeDegrees,
    seasonMode
  });
}

export function getLoadedBuildingCount() {
  return loadBuildingDataset().buildings.length;
}
