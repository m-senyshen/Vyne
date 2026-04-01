import type { PropertyPoint } from "@/lib/map-config";

export function getDestinationPoint(
  start: PropertyPoint,
  azimuthDegrees: number,
  distanceMeters: number
): PropertyPoint {
  const earthRadiusMeters = 6371000;
  const angularDistance = distanceMeters / earthRadiusMeters;
  const bearingRadians = (azimuthDegrees * Math.PI) / 180;
  const startLatitudeRadians = (start.latitude * Math.PI) / 180;
  const startLongitudeRadians = (start.longitude * Math.PI) / 180;

  // This uses a standard great-circle destination approximation, which is more than accurate
  // enough for a short local ray on a neighborhood-scale MVP map.
  const destinationLatitudeRadians = Math.asin(
    Math.sin(startLatitudeRadians) * Math.cos(angularDistance) +
      Math.cos(startLatitudeRadians) * Math.sin(angularDistance) * Math.cos(bearingRadians)
  );

  const destinationLongitudeRadians =
    startLongitudeRadians +
    Math.atan2(
      Math.sin(bearingRadians) * Math.sin(angularDistance) * Math.cos(startLatitudeRadians),
      Math.cos(angularDistance) -
        Math.sin(startLatitudeRadians) * Math.sin(destinationLatitudeRadians)
    );

  return {
    latitude: (destinationLatitudeRadians * 180) / Math.PI,
    longitude: (destinationLongitudeRadians * 180) / Math.PI
  };
}
