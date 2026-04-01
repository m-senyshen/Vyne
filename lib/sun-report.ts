import { formatTimeLabel } from "@/lib/date-time";
import type { DaySample, DaySampleStatus } from "@/lib/daylight-estimate";

type SunReportWindow = {
  label: string;
  durationHours: number;
  periodLabel: "morning" | "afternoon" | "evening";
};

export type SunReportSummary = {
  sunScore: number;
  sunScoreTenPoint: string;
  scoreLabel: "Bright" | "Mixed" | "Shaded";
  summaryStatement: string;
  bestSunlightWindow: string;
  mostObstructedWindow: string;
  hasMeaningfulDirectSunWindow: boolean;
};

function getPeriodLabel(midpointMinutes: number): SunReportWindow["periodLabel"] {
  if (midpointMinutes < 12 * 60) {
    return "morning";
  }

  if (midpointMinutes < 17 * 60) {
    return "afternoon";
  }

  return "evening";
}

function getLongestWindow(
  samples: DaySample[],
  targetStatus: DaySampleStatus,
  sampleIntervalMinutes: number
): SunReportWindow | null {
  let bestStartIndex = -1;
  let bestLength = 0;
  let currentStartIndex = -1;
  let currentLength = 0;

  for (let index = 0; index < samples.length; index += 1) {
    if (samples[index]?.status === targetStatus) {
      if (currentStartIndex === -1) {
        currentStartIndex = index;
        currentLength = 0;
      }

      currentLength += 1;

      if (currentLength > bestLength) {
        bestStartIndex = currentStartIndex;
        bestLength = currentLength;
      }

      continue;
    }

    currentStartIndex = -1;
    currentLength = 0;
  }

  if (bestStartIndex === -1 || bestLength === 0) {
    return null;
  }

  const startMinutes = samples[bestStartIndex]?.minutes ?? 0;
  const endMinutes = startMinutes + bestLength * sampleIntervalMinutes;
  const endHours = Math.floor(endMinutes / 60) % 24;
  const endRemainderMinutes = endMinutes % 60;
  const endTime = `${String(endHours).padStart(2, "0")}:${String(endRemainderMinutes).padStart(2, "0")}`;
  const midpointMinutes = startMinutes + (bestLength * sampleIntervalMinutes) / 2;

  return {
    label: `${formatTimeLabel(samples[bestStartIndex]?.time ?? "00:00")} - ${formatTimeLabel(endTime)}`,
    durationHours: (bestLength * sampleIntervalMinutes) / 60,
    periodLabel: getPeriodLabel(midpointMinutes)
  };
}

export function buildSunReportSummary(options: {
  daySamples: DaySample[];
  sampleIntervalMinutes: number;
  directSunHours: number;
  filteredSunHours: number;
  obstructedDaylightHours: number;
  sunlightScore: number;
}): SunReportSummary {
  const bestWindow = getLongestWindow(
    options.daySamples,
    "Direct sun likely",
    options.sampleIntervalMinutes
  );
  const obstructedWindow = getLongestWindow(
    options.daySamples,
    "Sun likely obstructed",
    options.sampleIntervalMinutes
  );
  const filteredWindow = getLongestWindow(
    options.daySamples,
    "Sun filtered by trees",
    options.sampleIntervalMinutes
  );
  const directWeightedHours = options.directSunHours + options.filteredSunHours * 0.5;
  // This score is intentionally simple and tunable. Direct sun is worth full credit,
  // filtered tree light gets partial credit, and the final value stays on a 0-100 scale.
  const normalizedSunScore = Math.max(0, Math.min(100, Math.round(options.sunlightScore)));
  const scoreLabel: SunReportSummary["scoreLabel"] =
    normalizedSunScore >= 75 ? "Bright" : normalizedSunScore >= 45 ? "Mixed" : "Shaded";

  let summaryStatement = "Sunlight conditions are mixed through the day with some nearby-building blockage.";

  if (options.directSunHours < 1.5 && options.filteredSunHours < 1.5) {
    summaryStatement = "Limited direct sunlight is likely because surrounding buildings block much of the day.";
  } else if (options.filteredSunHours >= options.directSunHours && filteredWindow) {
    summaryStatement = `Tree canopy softens much of the ${filteredWindow.periodLabel} light here, so expect more filtered sun than fully open exposure.`;
  } else if (bestWindow && options.obstructedDaylightHours <= 1.5 && normalizedSunScore >= 75) {
    summaryStatement = `This property receives strong ${bestWindow.periodLabel} sunlight with minimal nearby obstruction.`;
  } else if (bestWindow?.periodLabel === "morning" && options.obstructedDaylightHours >= 2) {
    summaryStatement = "Morning sunlight is strongest here, but nearby buildings appear to block more of the later day.";
  } else if (bestWindow?.periodLabel === "afternoon" && options.sunlightScore >= 25) {
    summaryStatement = "This property receives its strongest sunlight in the afternoon, with some nearby-building obstruction around it.";
  } else if (directWeightedHours >= 4 && bestWindow) {
    summaryStatement = `This property gets moderate sunlight through the ${bestWindow.periodLabel}, with a mix of open sun and some obstruction.`;
  } else if (options.obstructedDaylightHours > options.directSunHours) {
    summaryStatement = "Direct sunlight is fairly limited because nearby structures likely block a meaningful share of daylight.";
  }

  return {
    sunScore: normalizedSunScore,
    sunScoreTenPoint: (normalizedSunScore / 10).toFixed(1),
    scoreLabel,
    summaryStatement,
    bestSunlightWindow: bestWindow?.label ?? "No strong direct-sun window identified",
    mostObstructedWindow: obstructedWindow?.label ?? "No sustained obstructed window identified",
    hasMeaningfulDirectSunWindow: Boolean(bestWindow && bestWindow.durationHours >= 1)
  };
}
