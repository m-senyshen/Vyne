import type { PropertyPoint } from "@/lib/map-config";

export type SunlightScoreResult = {
  directSunHours: number | null;
  sunlightScore: number | null;
  sampleCount: number;
  sunnySampleCount: number;
  explanation: string;
};

export function calculateSunlightScore(
  date: string,
  analysisPoint: PropertyPoint
): SunlightScoreResult {
  void date;
  void analysisPoint;

  return {
    directSunHours: null,
    sunlightScore: null,
    sampleCount: 0,
    sunnySampleCount: 0,
    explanation: "Sunlight scoring temporarily simplified while basemap is stabilized."
  };
}
