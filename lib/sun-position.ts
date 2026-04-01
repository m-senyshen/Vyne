import SunCalc from "suncalc";
import type { PropertyPoint } from "@/lib/map-config";
import { buildLocalTimestamp } from "@/lib/date-time";

export type SunPositionResult = {
  altitudeDegrees: number;
  azimuthDegrees: number;
  isAboveHorizon: boolean;
  directionLabel: string;
};

function radiansToDegrees(value: number) {
  return (value * 180) / Math.PI;
}

function normalizeDegrees(value: number) {
  return (value + 360) % 360;
}

function getCompassDirection(azimuthDegrees: number) {
  if (azimuthDegrees >= 337.5 || azimuthDegrees < 22.5) return "north";
  if (azimuthDegrees < 67.5) return "northeast";
  if (azimuthDegrees < 112.5) return "east";
  if (azimuthDegrees < 157.5) return "southeast";
  if (azimuthDegrees < 202.5) return "south";
  if (azimuthDegrees < 247.5) return "southwest";
  if (azimuthDegrees < 292.5) return "west";
  return "northwest";
}

export function calculateSunPosition(
  point: PropertyPoint,
  selectedDate: string,
  selectedTime: string
): SunPositionResult {
  const timestamp = new Date(buildLocalTimestamp(selectedDate, selectedTime));
  const sunPosition = SunCalc.getPosition(timestamp, point.latitude, point.longitude);
  const altitudeDegrees = radiansToDegrees(sunPosition.altitude);

  // SunCalc azimuth is measured from south in radians. Convert to a standard compass bearing
  // where 0 is north, 90 is east, 180 is south, and 270 is west.
  const azimuthDegrees = normalizeDegrees(radiansToDegrees(sunPosition.azimuth) + 180);

  return {
    altitudeDegrees,
    azimuthDegrees,
    isAboveHorizon: altitudeDegrees > 0,
    directionLabel: getCompassDirection(azimuthDegrees)
  };
}

export function getSunPositionForDate(date: Date, point: PropertyPoint): SunPositionResult {
  const sunPosition = SunCalc.getPosition(date, point.latitude, point.longitude);
  const altitudeDegrees = radiansToDegrees(sunPosition.altitude);
  const azimuthDegrees = normalizeDegrees(radiansToDegrees(sunPosition.azimuth) + 180);

  return {
    altitudeDegrees,
    azimuthDegrees,
    isAboveHorizon: altitudeDegrees > 0,
    directionLabel: getCompassDirection(azimuthDegrees)
  };
}
