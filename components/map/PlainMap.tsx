"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl, { Marker, NavigationControl, Popup } from "maplibre-gl";
import { MAP_STYLE, SAMPLE_PROPERTY, TORONTO_VIEW_STATE, type PropertyPoint } from "@/lib/map-config";
import {
  formatTimeLabel,
  formatTorontoDateTime,
  getRoundedCurrentLocalDateTime,
  sliderValueToTime,
  timeToSliderValue
} from "@/lib/date-time";
import {
  SAMPLE_INTERVAL_MINUTES,
  calculateDaylightEstimate,
  getCurrentMomentBlockingBuildings,
  getCurrentMomentTreeFiltering,
  getDaySamples,
  getNearbyBuildings
} from "@/lib/daylight-estimate";
import { buildShadowFeatureCollection } from "@/lib/building-shadows";
import {
  getBuildingSelectionForViewport,
  type BuildingViewportSelection
} from "@/lib/buildings/loaders";
import { ACTIVE_BUILDING_RUNTIME_DELIVERY_FORMAT } from "@/lib/buildings/delivery";
import type { ViewportBounds } from "@/lib/buildings/model";
import { fetchOvertureBuildingSelection } from "@/lib/buildings/overture-client";
import { OVERTURE_BUILDINGS_ENABLED } from "@/lib/buildings/overture-config";
import { summarizeBuildingHeights } from "@/lib/buildings/quality";
import { BUILDING_LOADER_MODE, BUILDING_RUNTIME_BASE_PATH } from "@/lib/buildings/runtime-config";
import { fetchRuntimeBuildingSelection } from "@/lib/buildings/runtime-manifest-loader";
import { getPreferredBuildingSource } from "@/lib/buildings/source-priority";
import { getCurrentSunStatus } from "@/lib/current-sun-status";
import { TREE_SAMPLE_COVERAGE_AREAS } from "@/data/toronto-tree-canopy";
import { geocodeAddress, getAddressFromLatLng } from "@/lib/geocoding";
import { calculateSunPosition } from "@/lib/sun-position";
import { getDestinationPoint } from "@/lib/sun-direction-line";
import { buildSunReportSummary } from "@/lib/sun-report";
import { getEmptyTreeCanopySelection, getTreeCanopySelectionForViewport } from "@/lib/trees/loaders";
import { fetchRuntimeTreeCanopySelection } from "@/lib/trees/runtime-manifest-loader";
import {
  TREE_CANOPY_ENABLED,
  TREE_CANOPY_LOADER_MODE,
  TREE_CANOPY_RUNTIME_BASE_PATH
} from "@/lib/trees/runtime-config";
import type { SeasonMode, TreeCanopyViewportSelection } from "@/lib/trees/model";
import { getTreeVisualPlacement } from "@/lib/trees/visuals";

const BUILDING_SOURCE_ID = "sample-buildings";
const TREE_SOURCE_ID = "tree-canopy";
const TREE_LAYER_ID = "tree-canopy-layer";
const TREE_OUTLINE_LAYER_ID = "tree-canopy-outline-layer";
const TREE_VISUAL_SOURCE_ID = "tree-visuals";
const TREE_VISUAL_SHADOW_LAYER_ID = "tree-visual-shadow-layer";
const TREE_VISUAL_CROWN_LAYER_ID = "tree-visual-crown-layer";
const TREE_VISUAL_CORE_LAYER_ID = "tree-visual-core-layer";
const SHADOW_SOURCE_ID = "building-shadows";
const SHADOW_LAYER_ID = "building-shadows-layer";
const BUILDING_EXTRUSION_LAYER_ID = "sample-buildings-extrusion-layer";
const SUN_DIRECTION_SOURCE_ID = "sun-direction-line";
const SUN_DIRECTION_LAYER_ID = "sun-direction-line-layer";
const SUN_DIRECTION_POINT_LAYER_ID = "sun-direction-end-layer";
const INITIAL_DATE = "2025-06-21";
const INITIAL_TIME = "12:00";

function formatBuildingPopupContent(address: string, heightMeters: string) {
  return `<div class="space-y-1 text-sm text-slate-700"><div><span class="font-medium text-slate-900">Address:</span> ${address}</div><div><span class="font-medium text-slate-900">Height:</span> ${heightMeters} m</div></div>`;
}

type SceneLightingMode = "day" | "dusk" | "night";

type SceneLighting = {
  mode: SceneLightingMode;
  brightnessFactor: number;
  mapFilter: string;
  tintColor: string;
  tintOpacity: number;
  shadowOpacity: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function interpolate(start: number, end: number, amount: number) {
  return start + (end - start) * amount;
}

function hexToRgb(hex: string) {
  const normalized = hex.replace("#", "");

  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16)
  };
}

function rgbToHex(red: number, green: number, blue: number) {
  return `#${[red, green, blue]
    .map((value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0"))
    .join("")}`;
}

function interpolateHexColor(startHex: string, endHex: string, amount: number) {
  const start = hexToRgb(startHex);
  const end = hexToRgb(endHex);

  return rgbToHex(
    interpolate(start.r, end.r, amount),
    interpolate(start.g, end.g, amount),
    interpolate(start.b, end.b, amount)
  );
}

function buildPdfReportFileName(addressLabel: string | null) {
  const normalizedAddress = (addressLabel ?? "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  const baseName = normalizedAddress || "selected-location-sun-report";
  const withSuffix = baseName.endsWith("-sun-report") ? baseName : `${baseName}-sun-report`;

  return `${withSuffix}.pdf`;
}

function getSceneLighting(altitudeDegrees: number): SceneLighting {
  if (altitudeDegrees <= 0) {
    return {
      mode: "night",
      brightnessFactor: 0.8,
      mapFilter: "brightness(0.80) saturate(0.92)",
      tintColor: "#304766",
      tintOpacity: 0.08,
      shadowOpacity: 0
    };
  }

  if (altitudeDegrees < 15) {
    const amount = clamp(altitudeDegrees / 15, 0, 1);
    const brightnessFactor = interpolate(0.82, 0.94, amount);
    const saturateFactor = interpolate(0.94, 1.02, amount);
    const sepiaFactor = interpolate(0.12, 0.04, amount);

    return {
      mode: "dusk",
      brightnessFactor,
      mapFilter: `brightness(${brightnessFactor.toFixed(2)}) saturate(${saturateFactor.toFixed(
        2
      )}) sepia(${sepiaFactor.toFixed(2)})`,
      tintColor: interpolateHexColor("#d4deeb", "#f2dfb2", amount),
      tintOpacity: interpolate(0.035, 0.05, amount),
      shadowOpacity: interpolate(0.19, 0.16, amount)
    };
  }

  const amount = clamp((altitudeDegrees - 15) / 50, 0, 1);
  const brightnessFactor = interpolate(0.96, 1.06, amount);
  const saturateFactor = interpolate(1.02, 1.06, amount);

  return {
    mode: "day",
    brightnessFactor,
    mapFilter: `brightness(${brightnessFactor.toFixed(2)}) saturate(${saturateFactor.toFixed(2)})`,
    tintColor: interpolateHexColor("#f2dfb2", "#f6e8b7", amount),
    tintOpacity: interpolate(0.05, 0.06, amount),
    shadowOpacity: interpolate(0.15, 0.12, amount)
  };
}

export function PlainMap() {
  const [selectedPoint, setSelectedPoint] = useState<PropertyPoint>({
    longitude: SAMPLE_PROPERTY.longitude,
    latitude: SAMPLE_PROPERTY.latitude
  });
  const [selectedDate, setSelectedDate] = useState(INITIAL_DATE);
  const [selectedTime, setSelectedTime] = useState(INITIAL_TIME);
  const [selectedLocationLabel, setSelectedLocationLabel] = useState<string | null>(null);
  const [seasonMode, setSeasonMode] = useState<SeasonMode>("leaf-on");
  const [showShadows, setShowShadows] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMessage, setSearchMessage] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [geolocationStatus, setGeolocationStatus] = useState<
    "idle" | "attempted" | "success" | "denied" | "failed" | "unsupported"
  >("idle");
  const [locationViewSource, setLocationViewSource] = useState<"default" | "auto-geolocation" | "manual">(
    "default"
  );
  const [viewportBounds, setViewportBounds] = useState<ViewportBounds | null>(null);
  const [buildingSelection, setBuildingSelection] = useState<BuildingViewportSelection>(() =>
    getBuildingSelectionForViewport({
      viewport: null
    })
  );
  const [treeSelection, setTreeSelection] = useState<TreeCanopyViewportSelection>(() =>
    TREE_CANOPY_ENABLED ? getTreeCanopySelectionForViewport(null) : getEmptyTreeCanopySelection()
  );
  const [resolvedLoaderMode, setResolvedLoaderMode] = useState<
    "demo" | "real-manifest" | "overture"
  >("demo");
  const [loaderStatusNote, setLoaderStatusNote] = useState("Demo chunk loader active.");
  const [resolvedTreeLoaderMode, setResolvedTreeLoaderMode] = useState<
    "demo" | "real-manifest" | "disabled"
  >(TREE_CANOPY_ENABLED ? "demo" : "disabled");
  const [treeLoaderStatusNote, setTreeLoaderStatusNote] = useState(
    TREE_CANOPY_ENABLED
      ? "Demo canopy loader active."
      : "Tree canopy loading is intentionally disabled until a real Toronto canopy runtime dataset is prepared."
  );
  const [hasAppliedLocalDateTime, setHasAppliedLocalDateTime] = useState(false);
  const [isMapReady, setIsMapReady] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const sourceUpdateCountRef = useRef(0);
  const reverseGeocodeRequestIdRef = useRef(0);
  const addressCacheRef = useRef(new Map<string, string>());
  const addressRequestCacheRef = useRef(new Map<string, Promise<string>>());
  const hasAttemptedGeolocationRef = useRef(false);
  const hasUserChosenLocationRef = useRef(false);
  const resolveAddressForPointRef = useRef<
    ((latitude: number, longitude: number) => Promise<string>) | null
  >(null);
  const selectedDateTimeLabel = formatTorontoDateTime(selectedDate, selectedTime);
  const selectedTimeMinutes = timeToSliderValue(selectedTime);
  const loadedBuildingCount = buildingSelection.buildings.length;
  const buildingHeightStats = summarizeBuildingHeights(buildingSelection.buildings);
  const validHeightBuildingCount = buildingHeightStats.validBuildingCount;
  const preferredBuildingSource = getPreferredBuildingSource(selectedPoint);
  const isToronto3DMassingSource = buildingSelection.sourceName
    .toLowerCase()
    .includes("toronto-3d-massing");
  const isFullTorontoRuntimeDetected =
    resolvedLoaderMode === "real-manifest" &&
    buildingSelection.runtimeBasePath === BUILDING_RUNTIME_BASE_PATH &&
    isToronto3DMassingSource;
  const isOvertureSource =
    resolvedLoaderMode === "overture" || buildingSelection.sourceName.toLowerCase().includes("overture");
  const loaderModeLabel = isFullTorontoRuntimeDetected
    ? "REAL TORONTO"
    : isOvertureSource
      ? "OVERTURE AOI"
      : "DEMO FALLBACK";
  const hasTreeCoverageInView = treeSelection.loadedTreeCount > 0;
  const isFullTorontoCanopyRuntimeDetected =
    TREE_CANOPY_ENABLED &&
    resolvedTreeLoaderMode === "real-manifest" &&
    treeSelection.runtimeBasePath === TREE_CANOPY_RUNTIME_BASE_PATH &&
    treeSelection.sourceName.toLowerCase().includes("toronto-canopy");
  const treeLoaderModeLabel =
    !TREE_CANOPY_ENABLED
      ? "DISABLED"
      : isFullTorontoCanopyRuntimeDetected
        ? "REAL TORONTO"
        : "DEMO FALLBACK";
  const viewportCenter = viewportBounds
    ? {
        longitude: (viewportBounds.west + viewportBounds.east) / 2,
        latitude: (viewportBounds.south + viewportBounds.north) / 2
      }
    : null;
  const sunPosition = calculateSunPosition(selectedPoint, selectedDate, selectedTime);
  const sceneLighting = getSceneLighting(sunPosition.altitudeDegrees);
  const daylightEstimate = calculateDaylightEstimate(
    selectedPoint,
    selectedDate,
    selectedTime,
    buildingSelection.buildings,
    treeSelection.trees,
    seasonMode
  );
  const daySamples = getDaySamples(
    selectedPoint,
    selectedDate,
    buildingSelection.buildings,
    treeSelection.trees,
    seasonMode
  );
  const nearbyBuildings = getNearbyBuildings(selectedPoint, buildingSelection.buildings);
  const currentMomentBlockingBuildings = getCurrentMomentBlockingBuildings(
    selectedPoint,
    selectedDate,
    selectedTime,
    buildingSelection.buildings
  );
  const currentMomentTreeImpact = getCurrentMomentTreeFiltering(
    selectedPoint,
    selectedDate,
    selectedTime,
    treeSelection.trees,
    seasonMode
  );
  const currentSunStatus = getCurrentSunStatus({
    isAboveHorizon: sunPosition.isAboveHorizon,
    blockingBuildingId: currentMomentBlockingBuildings[0]?.id ?? null,
    isTreeFiltered:
      currentMomentBlockingBuildings.length === 0 && currentMomentTreeImpact.isFiltered,
    seasonMode,
    treeCount: currentMomentTreeImpact.intersectingTrees.length
  });
  const sunReportSummary = buildSunReportSummary({
    daySamples,
    sampleIntervalMinutes: SAMPLE_INTERVAL_MINUTES,
    directSunHours: daylightEstimate.directSunHours,
    filteredSunHours: daylightEstimate.filteredSunHours,
    obstructedDaylightHours: daylightEstimate.obstructedDaylightHours,
    sunlightScore: daylightEstimate.sunlightScore
  });
  const currentSampleIndex = Math.min(
    daySamples.length - 1,
    Math.floor(selectedTimeMinutes / SAMPLE_INTERVAL_MINUTES)
  );
  const propertyLocationLabel = selectedLocationLabel ?? "Unknown address";
  const selectedDateLabel = formatTorontoDateTime(selectedDate, "12:00").split(" at ")[0] ?? selectedDate;
  const sunlightDurationSummary =
    daylightEstimate.filteredSunHours >= 0.25
      ? `${daylightEstimate.directSunHours.toFixed(1)} hrs direct, ${daylightEstimate.filteredSunHours.toFixed(
          1
        )} hrs filtered`
      : `${daylightEstimate.directSunHours.toFixed(1)} hrs direct sun`;
  const compactSummaryLine =
    sunlightDurationSummary.trim().length > 0 ? sunlightDurationSummary : "Sun conditions vary through the day.";
  const statusSummaryLine =
    currentSunStatus.label === "Direct sun likely"
      ? "Direct sun is likely at this time."
      : currentSunStatus.label === "Sun filtered by trees"
        ? "Filtered light is likely at this time."
        : currentSunStatus.label === "Sun likely obstructed"
          ? "Mostly shaded at this time."
          : "Sun conditions available after search.";
  const compactTakeaway =
    currentSunStatus.label === "Direct sun likely" || currentSunStatus.label === "Sun filtered by trees"
      ? sunReportSummary.summaryStatement
      : `${sunReportSummary.summaryStatement} Best window: ${sunReportSummary.bestSunlightWindow}.`;
  const compactTakeawayLine =
    compactTakeaway.trim().length > 0
      ? compactTakeaway
      : currentSunStatus.label === "Direct sun likely"
        ? "Direct sun is likely for part of the day."
        : currentSunStatus.label === "Sun filtered by trees"
          ? "Sunlight is softer here because of nearby tree cover."
          : currentSunStatus.label === "Sun likely obstructed"
            ? "Shade is more likely during this time."
            : "Best sunlight is around midday.";
  const sunReportStatusClassName =
    currentSunStatus.label === "Direct sun likely"
      ? "bg-[rgba(236,208,126,0.96)] text-slate-950"
      : currentSunStatus.label === "Sun filtered by trees"
        ? "bg-[rgba(236,208,126,0.24)] text-amber-50"
        : currentSunStatus.label === "Sun likely obstructed"
          ? "bg-white/12 text-white"
          : "bg-[rgba(198,208,224,0.18)] text-slate-100";
  const pdfReportFileName = buildPdfReportFileName(selectedLocationLabel);
  const getAddressCacheKey = useCallback((latitude: number, longitude: number) => {
    return `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  }, []);
  const resolveAddressForPoint = useCallback(
    async (latitude: number, longitude: number) => {
      const cacheKey = getAddressCacheKey(latitude, longitude);
      const cachedAddress = addressCacheRef.current.get(cacheKey);

      if (cachedAddress) {
        return cachedAddress;
      }

      const pendingRequest = addressRequestCacheRef.current.get(cacheKey);

      if (pendingRequest) {
        return pendingRequest;
      }

      const nextRequest = getAddressFromLatLng(latitude, longitude).then((label) => {
        addressCacheRef.current.set(cacheKey, label);
        addressRequestCacheRef.current.delete(cacheKey);
        return label;
      });

      addressRequestCacheRef.current.set(cacheKey, nextRequest);
      return nextRequest;
    },
    [getAddressCacheKey]
  );
  const requestBrowserGeolocation = useCallback(
    (options?: { userInitiated?: boolean }) => {
      const userInitiated = options?.userInitiated ?? false;

      if (typeof navigator === "undefined" || !navigator.geolocation) {
        setGeolocationStatus("unsupported");
        console.info("Vyne geolocation unavailable in this browser/context.");
        return;
      }

      if (isLocating) {
        return;
      }

      hasAttemptedGeolocationRef.current = true;
      setIsLocating(true);
      setGeolocationStatus("attempted");

      // MVP choice: prefer a reasonably fresh cached location and avoid slow high-accuracy GPS
      // because fast initial centering matters more than pinpoint precision for this map.
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setIsLocating(false);

          if (!userInitiated && hasUserChosenLocationRef.current) {
            console.info("Vyne auto-geolocation ignored because the user already chose a location.");
            return;
          }

          const nextPoint = {
            longitude: position.coords.longitude,
            latitude: position.coords.latitude
          };

          if (userInitiated) {
            hasUserChosenLocationRef.current = true;
          }

          setGeolocationStatus("success");
          setLocationViewSource(userInitiated ? "manual" : "auto-geolocation");
          setSelectedLocationLabel("Looking up address...");
          setSelectedPoint(nextPoint);
          mapRef.current?.flyTo({
            center: [nextPoint.longitude, nextPoint.latitude],
            zoom: Math.max(mapRef.current.getZoom(), 15),
            essential: true
          });
          console.info("Vyne geolocation succeeded", {
            latitude: nextPoint.latitude,
            longitude: nextPoint.longitude,
            userInitiated
          });
        },
        (error) => {
          setIsLocating(false);
          setGeolocationStatus(error.code === error.PERMISSION_DENIED ? "denied" : "failed");
          console.info("Vyne geolocation unavailable, using default or user-selected location.", {
            code: error.code,
            message: error.message,
            userInitiated
          });
        },
        {
          enableHighAccuracy: false,
          timeout: 6000,
          maximumAge: 5 * 60 * 1000
        }
      );
    },
    [isLocating]
  );
  const buildingFeatureCollection = useMemo(() => {
    const nearbyIds = new Set(nearbyBuildings.map((building) => building.id));
    const currentBlockingIds = new Set(currentMomentBlockingBuildings.map((building) => building.id));

    return {
      type: "FeatureCollection" as const,
      features: buildingSelection.buildings.map((building) => ({
        type: "Feature" as const,
        geometry: {
          type: building.geometry.type,
          coordinates: building.geometry.coordinates
        },
        properties: {
          id: building.id,
          heightMeters: building.heightMeters,
          baseMeters: building.baseMeters ?? 0,
          isNearby: nearbyIds.has(building.id),
          isBlocking: currentBlockingIds.has(building.id)
        }
      }))
    };
  }, [buildingSelection.buildings, currentMomentBlockingBuildings, nearbyBuildings]);
  const treeFeatureCollection = useMemo(() => {
    const activeTreeIds = new Set(currentMomentTreeImpact.intersectingTrees.map((tree) => tree.id));

    return {
      type: "FeatureCollection" as const,
      features: treeSelection.trees.map((tree) => ({
        type: "Feature" as const,
        geometry:
          tree.geometry.type === "Polygon"
            ? {
                type: "Polygon" as const,
                coordinates: tree.geometry.coordinates
              }
            : {
                type: "MultiPolygon" as const,
                coordinates: tree.geometry.coordinates
              },
        properties: {
          id: tree.id,
          isFiltering: activeTreeIds.has(tree.id)
        }
      }))
    };
  }, [currentMomentTreeImpact.intersectingTrees, treeSelection.trees]);
  const treeVisualFeatureCollection = useMemo(() => {
    const activeTreeIds = new Set(currentMomentTreeImpact.intersectingTrees.map((tree) => tree.id));

    return {
      type: "FeatureCollection" as const,
      features: treeSelection.trees.map((tree) => {
        const visualPlacement = getTreeVisualPlacement(tree);

        return {
          type: "Feature" as const,
          geometry: {
            type: "Point" as const,
            coordinates: [visualPlacement.longitude, visualPlacement.latitude]
          },
          properties: {
            id: tree.id,
            isFiltering: activeTreeIds.has(tree.id),
            crownScale: visualPlacement.crownScale,
            crownRadiusMeters: visualPlacement.crownRadiusMeters,
            heightMeters: tree.heightMeters
          }
        };
      })
    };
  }, [currentMomentTreeImpact.intersectingTrees, treeSelection.trees]);
  const shadowComputation = useMemo(() => {
    return buildShadowFeatureCollection({
      buildings: buildingSelection.buildings,
      sunAltitudeDegrees: sunPosition.altitudeDegrees,
      sunAzimuthDegrees: sunPosition.azimuthDegrees,
      enabled: showShadows
    });
  }, [
    buildingSelection.buildings,
    showShadows,
    sunPosition.altitudeDegrees,
    sunPosition.azimuthDegrees
  ]);

  const sunDirectionFeatureCollection = useMemo(() => {
    if (!sunPosition.isAboveHorizon) {
      return {
        type: "FeatureCollection" as const,
        features: []
      };
    }

    const endPoint = getDestinationPoint(selectedPoint, sunPosition.azimuthDegrees, 180);

    return {
      type: "FeatureCollection" as const,
      features: [
        {
          type: "Feature" as const,
          geometry: {
            type: "LineString" as const,
            coordinates: [
              [selectedPoint.longitude, selectedPoint.latitude],
              [endPoint.longitude, endPoint.latitude]
            ]
          },
          properties: {}
        },
        {
          type: "Feature" as const,
          geometry: {
            type: "Point" as const,
            coordinates: [endPoint.longitude, endPoint.latitude]
          },
          properties: {}
        }
      ]
    };
  }, [selectedPoint, sunPosition.azimuthDegrees, sunPosition.isAboveHorizon]);
  const buildingFeatureCollectionRef = useRef(buildingFeatureCollection);
  const treeFeatureCollectionRef = useRef(treeFeatureCollection);
  const treeVisualFeatureCollectionRef = useRef(treeVisualFeatureCollection);
  const shadowFeatureCollectionRef = useRef(shadowComputation.featureCollection);
  const sunDirectionFeatureCollectionRef = useRef(sunDirectionFeatureCollection);
  const activeBuildingsRef = useRef(buildingSelection.buildings);

  useEffect(() => {
    buildingFeatureCollectionRef.current = buildingFeatureCollection;
  }, [buildingFeatureCollection]);

  useEffect(() => {
    treeFeatureCollectionRef.current = treeFeatureCollection;
  }, [treeFeatureCollection]);

  useEffect(() => {
    treeVisualFeatureCollectionRef.current = treeVisualFeatureCollection;
  }, [treeVisualFeatureCollection]);

  useEffect(() => {
    shadowFeatureCollectionRef.current = shadowComputation.featureCollection;
  }, [shadowComputation.featureCollection]);

  useEffect(() => {
    activeBuildingsRef.current = buildingSelection.buildings;
  }, [buildingSelection.buildings]);

  useEffect(() => {
    if (hasAppliedLocalDateTime) {
      return;
    }

    const roundedNow = getRoundedCurrentLocalDateTime();
    setSelectedDate(roundedNow.date);
    setSelectedTime(roundedNow.time);
    setHasAppliedLocalDateTime(true);
  }, [hasAppliedLocalDateTime]);

  useEffect(() => {
    resolveAddressForPointRef.current = resolveAddressForPoint;
  }, [resolveAddressForPoint]);

  useEffect(() => {
    if (hasAttemptedGeolocationRef.current || hasUserChosenLocationRef.current) {
      return;
    }

    if (!isMapReady || !mapRef.current) {
      return;
    }

    requestBrowserGeolocation();
  }, [isMapReady, requestBrowserGeolocation]);

  useEffect(() => {
    const cacheKey = getAddressCacheKey(selectedPoint.latitude, selectedPoint.longitude);
    const cachedAddress = addressCacheRef.current.get(cacheKey);

    if (cachedAddress) {
      setSelectedLocationLabel(cachedAddress);
      return;
    }

    const requestId = reverseGeocodeRequestIdRef.current + 1;
    reverseGeocodeRequestIdRef.current = requestId;
    setSelectedLocationLabel((currentLabel) => {
      return currentLabel && currentLabel !== "Unknown address" ? currentLabel : "Looking up address...";
    });

    const timeoutId = window.setTimeout(() => {
      void resolveAddressForPoint(selectedPoint.latitude, selectedPoint.longitude).then((label) => {
        if (reverseGeocodeRequestIdRef.current !== requestId) {
          return;
        }

        setSelectedLocationLabel(label);
      });
    }, 350);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [getAddressCacheKey, resolveAddressForPoint, selectedPoint]);

  useEffect(() => {
    let isCancelled = false;

    async function loadVisibleBuildings() {
      const tryOvertureSelection = async () => {
        if (!OVERTURE_BUILDINGS_ENABLED) {
          throw new Error("Overture Buildings fallback is disabled.");
        }

        return fetchOvertureBuildingSelection({
          centerPoint: selectedPoint
        });
      };

      if (BUILDING_LOADER_MODE === "demo") {
        setBuildingSelection(
          getBuildingSelectionForViewport({
            viewport: viewportBounds,
            zoom: mapRef.current?.getZoom()
          })
        );
        setResolvedLoaderMode("demo");
        setLoaderStatusNote("Demo chunk loader active.");
        return;
      }

      if (preferredBuildingSource === "overture") {
        try {
          const overtureSelection = await tryOvertureSelection();

          if (!isCancelled) {
            setBuildingSelection(overtureSelection);
            setResolvedLoaderMode("overture");
            setLoaderStatusNote("Overture Buildings area-of-interest query loaded around the selected property.");
          }
        } catch (error) {
          console.warn("Vyne Overture Buildings loading failed, falling back to demo loader.", error);
          const fallbackReason = error instanceof Error ? error.message : "Unknown Overture failure.";

          if (!isCancelled) {
            setBuildingSelection(
              getBuildingSelectionForViewport({
                viewport: viewportBounds,
                zoom: mapRef.current?.getZoom()
              })
            );
            setResolvedLoaderMode("demo");
            setLoaderStatusNote(
              `Overture Buildings was unavailable for this area, so the app fell back to the local demo chunk loader. ${fallbackReason}`
            );
          }
        }

        return;
      }

      if (BUILDING_LOADER_MODE === "real-manifest" || BUILDING_LOADER_MODE === "auto") {
        try {
          const runtimeSelection = await fetchRuntimeBuildingSelection({
            viewport: viewportBounds
          });

          if (!isCancelled) {
            setBuildingSelection(runtimeSelection);
            setResolvedLoaderMode("real-manifest");
            setLoaderStatusNote("Real manifest chunks loaded for the current viewport.");
          }
        } catch (error) {
          console.warn("Vyne Toronto runtime loading failed.", error);

          try {
            const overtureSelection = await tryOvertureSelection();

            if (!isCancelled) {
              setBuildingSelection(overtureSelection);
              setResolvedLoaderMode("overture");
              setLoaderStatusNote(
                "Toronto runtime data was unavailable, so the app fell back to an Overture Buildings area-of-interest query."
              );
            }
          } catch (overtureError) {
            console.warn("Vyne Overture Buildings fallback failed, falling back to demo loader.", overtureError);
            const fallbackReason =
              overtureError instanceof Error ? overtureError.message : "Unknown Overture failure.";

            if (!isCancelled) {
              setBuildingSelection(
                getBuildingSelectionForViewport({
                  viewport: viewportBounds,
                  zoom: mapRef.current?.getZoom()
                })
              );
              setResolvedLoaderMode("demo");
              setLoaderStatusNote(
                `Real manifest data was not available, so the app fell back to the local demo chunk loader. ${fallbackReason}`
              );
            }
          }
        }

        return;
      }
    }

    void loadVisibleBuildings();

    return () => {
      isCancelled = true;
    };
  }, [preferredBuildingSource, selectedPoint, viewportBounds]);

  useEffect(() => {
    let isCancelled = false;

    async function loadVisibleCanopy() {
      if (!TREE_CANOPY_ENABLED) {
        if (!isCancelled) {
          setTreeSelection(getEmptyTreeCanopySelection());
          setResolvedTreeLoaderMode("disabled");
          setTreeLoaderStatusNote(
            "Tree canopy loading is intentionally disabled until a real Toronto canopy runtime dataset is prepared."
          );
        }

        return;
      }

      if (TREE_CANOPY_LOADER_MODE === "real-manifest" || TREE_CANOPY_LOADER_MODE === "auto") {
        try {
          const runtimeSelection = await fetchRuntimeTreeCanopySelection({
            viewport: viewportBounds
          });

          if (!isCancelled) {
            setTreeSelection(runtimeSelection);
            setResolvedTreeLoaderMode("real-manifest");
            setTreeLoaderStatusNote("Real canopy manifest chunks loaded for the current viewport.");
          }
        } catch (error) {
          console.warn("Vyne real canopy manifest loading failed, falling back to demo canopy loader.", error);

          if (!isCancelled) {
            setTreeSelection(getTreeCanopySelectionForViewport(viewportBounds));
            setResolvedTreeLoaderMode("demo");
            setTreeLoaderStatusNote(
              "Real canopy manifest data was not available, so the app fell back to the local canopy sample loader."
            );
          }
        }

        return;
      }

      setTreeSelection(getTreeCanopySelectionForViewport(viewportBounds));
      setResolvedTreeLoaderMode("demo");
      setTreeLoaderStatusNote("Demo canopy loader active.");
    }

    void loadVisibleCanopy();

    return () => {
      isCancelled = true;
    };
  }, [viewportBounds]);

  useEffect(() => {
    sunDirectionFeatureCollectionRef.current = sunDirectionFeatureCollection;
  }, [sunDirectionFeatureCollection]);

  useEffect(() => {
    console.log("Vyne chunk loading triggered", {
      requestedLoaderMode: BUILDING_LOADER_MODE,
      resolvedLoaderMode,
      updateOn: "moveend",
      viewportBounds,
      loadedChunkCount: buildingSelection.loadedChunkCount,
      loadedChunkIds: buildingSelection.loadedChunkIds
    });
    console.log("Vyne chunk loading completed", {
      loadedBuildingCount: buildingSelection.buildings.length
    });
  }, [
    buildingSelection.buildings.length,
    buildingSelection.loadedChunkCount,
    buildingSelection.loadedChunkIds,
    resolvedLoaderMode,
    viewportBounds
  ]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return;
    }

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [TORONTO_VIEW_STATE.longitude, TORONTO_VIEW_STATE.latitude],
      zoom: TORONTO_VIEW_STATE.zoom,
      pitch: TORONTO_VIEW_STATE.pitch,
      bearing: TORONTO_VIEW_STATE.bearing,
      attributionControl: false
    });

    console.log("Vyne map component mounted");
    console.log("Vyne plain map created");
    // This basemap gives street and neighborhood context, but not guaranteed building footprints.
    // Building-level visualization will need a dedicated building data layer or a building-rich style.

    map.addControl(
      new NavigationControl({
        showCompass: false,
        visualizePitch: false
      }),
      "top-left"
    );

    map.on("load", () => {
      console.log("Vyne plain map loaded");

      setViewportBounds(syncViewportBounds(map));

      map.addSource(BUILDING_SOURCE_ID, {
        type: "geojson",
        data: buildingFeatureCollectionRef.current
      });
      console.log("Vyne building source added");

      map.addSource(TREE_SOURCE_ID, {
        type: "geojson",
        data: treeFeatureCollectionRef.current
      });
      console.log("Vyne tree canopy source added");

      map.addSource(TREE_VISUAL_SOURCE_ID, {
        type: "geojson",
        data: treeVisualFeatureCollectionRef.current
      });
      console.log("Vyne tree visual source added");

      map.addLayer({
        id: TREE_LAYER_ID,
        type: "fill",
        source: TREE_SOURCE_ID,
        paint: {
          "fill-color": [
            "case",
            ["get", "isFiltering"],
            "#ca8a04",
            "#3f7d4b"
          ],
          "fill-opacity": [
            "case",
            ["get", "isFiltering"],
            0.08,
            0.03
          ]
        }
      });
      map.addLayer({
        id: TREE_OUTLINE_LAYER_ID,
        type: "line",
        source: TREE_SOURCE_ID,
        paint: {
          "line-color": [
            "case",
            ["get", "isFiltering"],
            "#a16207",
            "#2f6a3d"
          ],
          "line-width": 1.4,
          "line-opacity": 0.06
        }
      });
      map.addLayer({
        id: TREE_VISUAL_SHADOW_LAYER_ID,
        type: "circle",
        source: TREE_VISUAL_SOURCE_ID,
        paint: {
          "circle-pitch-scale": "map",
          "circle-pitch-alignment": "map",
          "circle-color": "#0f172a",
          "circle-opacity": 0.08,
          "circle-blur": 0.35,
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            ["*", ["get", "crownScale"], 5],
            16,
            ["*", ["get", "crownScale"], 12]
          ],
          "circle-translate": [0, 3]
        }
      });
      map.addLayer({
        id: TREE_VISUAL_CROWN_LAYER_ID,
        type: "circle",
        source: TREE_VISUAL_SOURCE_ID,
        paint: {
          "circle-pitch-scale": "map",
          "circle-pitch-alignment": "map",
          "circle-color": [
            "case",
            ["get", "isFiltering"],
            "#c0841a",
            "#4b8a57"
          ],
          "circle-opacity": 0.86,
          "circle-stroke-width": 1,
          "circle-stroke-color": [
            "case",
            ["get", "isFiltering"],
            "#9a670f",
            "#2f6a3d"
          ],
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            ["*", ["get", "crownScale"], 4.4],
            16,
            ["*", ["get", "crownScale"], 10.6]
          ]
        }
      });
      map.addLayer({
        id: TREE_VISUAL_CORE_LAYER_ID,
        type: "circle",
        source: TREE_VISUAL_SOURCE_ID,
        paint: {
          "circle-pitch-scale": "map",
          "circle-pitch-alignment": "map",
          "circle-color": [
            "case",
            ["get", "isFiltering"],
            "#f2cc63",
            "#74b26c"
          ],
          "circle-opacity": 0.42,
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            ["*", ["get", "crownScale"], 2.2],
            16,
            ["*", ["get", "crownScale"], 5.2]
          ]
        }
      });
      console.log("Vyne tree visual layers added");

      map.addSource(SHADOW_SOURCE_ID, {
        type: "geojson",
        data: shadowFeatureCollectionRef.current
      });
      console.log("Vyne shadow source added");

      map.addLayer({
        id: SHADOW_LAYER_ID,
        type: "fill",
        source: SHADOW_SOURCE_ID,
        paint: {
          "fill-color": "#0f172a",
          "fill-opacity": 0.14
        }
      });
      console.log("Vyne shadow layer added");

      map.addLayer({
        id: BUILDING_EXTRUSION_LAYER_ID,
        type: "fill-extrusion",
        source: BUILDING_SOURCE_ID,
        paint: {
          "fill-extrusion-color": [
            "case",
            ["get", "isBlocking"],
            "#2563eb",
            ["get", "isNearby"],
            "#7c8aa0",
            "#94a3b8"
          ],
          "fill-extrusion-opacity": 0.88,
          "fill-extrusion-height": ["get", "heightMeters"],
          "fill-extrusion-base": ["coalesce", ["get", "baseMeters"], 0],
          "fill-extrusion-vertical-gradient": true
        }
      });
      console.log("Vyne building extrusion layer added");

      map.addSource(SUN_DIRECTION_SOURCE_ID, {
        type: "geojson",
        data: sunDirectionFeatureCollectionRef.current
      });
      console.log("Vyne sun direction source added");

      map.addLayer({
        id: SUN_DIRECTION_LAYER_ID,
        type: "line",
        source: SUN_DIRECTION_SOURCE_ID,
        filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": "#f59e0b",
          "line-width": 3,
          "line-opacity": 0.9
        }
      });
      console.log("Vyne sun direction line layer added");

      map.addLayer({
        id: SUN_DIRECTION_POINT_LAYER_ID,
        type: "circle",
        source: SUN_DIRECTION_SOURCE_ID,
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 4,
          "circle-color": "#f59e0b",
          "circle-stroke-width": 1,
          "circle-stroke-color": "#ffffff"
        }
      });
      console.log("Vyne sun direction point layer added");
    });

    map.on("moveend", () => {
      setViewportBounds(syncViewportBounds(map));
    });

    map.on("styledata", () => {
      console.log("Vyne plain map style loaded");
    });

    map.on("error", (event) => {
      console.error("Vyne plain map error", event.error ?? event);
    });
    map.on("mouseenter", BUILDING_EXTRUSION_LAYER_ID, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", BUILDING_EXTRUSION_LAYER_ID, () => {
      map.getCanvas().style.cursor = "";
    });
    map.on("click", BUILDING_EXTRUSION_LAYER_ID, (event) => {
      event.originalEvent?.stopPropagation();
      const feature = event.features?.[0];

      if (!feature || feature.geometry.type !== "Polygon") {
        return;
      }

      const building = activeBuildingsRef.current.find((candidate) => candidate.id === feature.properties?.id);

      if (!building) {
        return;
      }

      const heightMeters = String(feature.properties?.heightMeters ?? "n/a");
      const popup = new Popup({ closeButton: false, closeOnClick: true, offset: 12 })
        .setLngLat([building.center.longitude, building.center.latitude])
        .setHTML(formatBuildingPopupContent("Looking up address...", heightMeters))
        .addTo(map);

      hasUserChosenLocationRef.current = true;
      setLocationViewSource("manual");
      setSelectedPoint({
        longitude: building.center.longitude,
        latitude: building.center.latitude
      });
      setSelectedLocationLabel("Looking up address...");

      const addressRequest = resolveAddressForPointRef.current?.(
        building.center.latitude,
        building.center.longitude
      );

      void addressRequest?.then((address) => {
        if (!popup.isOpen()) {
          return;
        }

        popup.setHTML(formatBuildingPopupContent(address, heightMeters));
      });
    });

    const marker = new Marker()
      .setLngLat([SAMPLE_PROPERTY.longitude, SAMPLE_PROPERTY.latitude])
      .addTo(map);

    map.on("click", (event) => {
      hasUserChosenLocationRef.current = true;
      setLocationViewSource("manual");
      setSelectedLocationLabel("Looking up address...");
      setSelectedPoint({
        longitude: event.lngLat.lng,
        latitude: event.lngLat.lat
      });
    });

    mapRef.current = map;
    markerRef.current = marker;
    setIsMapReady(true);

    return () => {
      marker.remove();
      map.remove();
      markerRef.current = null;
      mapRef.current = null;
      setIsMapReady(false);
    };
  }, []);

  useEffect(() => {
    if (!markerRef.current) {
      return;
    }

    markerRef.current.setLngLat([selectedPoint.longitude, selectedPoint.latitude]);
  }, [selectedPoint]);

  useEffect(() => {
    if (!mapRef.current) {
      return;
    }

    const treeSource = mapRef.current.getSource(TREE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    const treeVisualSource = mapRef.current.getSource(TREE_VISUAL_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;

    if (treeSource) {
      treeSource.setData(treeFeatureCollection);
    }

    if (treeVisualSource) {
      treeVisualSource.setData(treeVisualFeatureCollection);
    }

    const treeLayer = mapRef.current.getLayer(TREE_LAYER_ID);

    if (treeLayer) {
      mapRef.current.setPaintProperty(
        TREE_LAYER_ID,
        "fill-color",
        [
          "case",
          ["get", "isFiltering"],
          "#ca8a04",
          seasonMode === "leaf-on" ? "#3f7d4b" : "#94a36b"
        ]
      );
      mapRef.current.setPaintProperty(
        TREE_LAYER_ID,
        "fill-opacity",
        [
          "case",
          ["get", "isFiltering"],
          seasonMode === "leaf-on" ? 0.08 : 0.06,
          seasonMode === "leaf-on" ? 0.03 : 0.02
        ]
      );
    }

    const treeOutlineLayer = mapRef.current.getLayer(TREE_OUTLINE_LAYER_ID);

    if (treeOutlineLayer) {
      mapRef.current.setPaintProperty(
        TREE_OUTLINE_LAYER_ID,
        "line-color",
        [
          "case",
          ["get", "isFiltering"],
          "#a16207",
          seasonMode === "leaf-on" ? "#2f6a3d" : "#7f8c57"
        ]
      );
      mapRef.current.setPaintProperty(
        TREE_OUTLINE_LAYER_ID,
        "line-opacity",
        seasonMode === "leaf-on" ? 0.06 : 0.04
      );
    }

    const treeVisualCrownLayer = mapRef.current.getLayer(TREE_VISUAL_CROWN_LAYER_ID);
    const treeVisualCoreLayer = mapRef.current.getLayer(TREE_VISUAL_CORE_LAYER_ID);

    if (treeVisualCrownLayer) {
      mapRef.current.setPaintProperty(
        TREE_VISUAL_CROWN_LAYER_ID,
        "circle-color",
        [
          "case",
          ["get", "isFiltering"],
          "#c0841a",
          seasonMode === "leaf-on" ? "#4b8a57" : "#8f9670"
        ]
      );
      mapRef.current.setPaintProperty(
        TREE_VISUAL_CROWN_LAYER_ID,
        "circle-opacity",
        seasonMode === "leaf-on" ? 0.86 : 0.72
      );
      mapRef.current.setPaintProperty(
        TREE_VISUAL_CROWN_LAYER_ID,
        "circle-stroke-color",
        [
          "case",
          ["get", "isFiltering"],
          "#9a670f",
          seasonMode === "leaf-on" ? "#2f6a3d" : "#727750"
        ]
      );
    }

    if (treeVisualCoreLayer) {
      mapRef.current.setPaintProperty(
        TREE_VISUAL_CORE_LAYER_ID,
        "circle-color",
        [
          "case",
          ["get", "isFiltering"],
          "#f2cc63",
          seasonMode === "leaf-on" ? "#74b26c" : "#c3b38a"
        ]
      );
      mapRef.current.setPaintProperty(
        TREE_VISUAL_CORE_LAYER_ID,
        "circle-opacity",
        seasonMode === "leaf-on" ? 0.42 : 0.24
      );
    }

    const shadowSource = mapRef.current.getSource(SHADOW_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;

    if (shadowSource) {
      shadowSource.setData(shadowComputation.featureCollection);
      if (mapRef.current.getLayer(SHADOW_LAYER_ID)) {
        mapRef.current.setPaintProperty(SHADOW_LAYER_ID, "fill-color", "#0f172a");
        mapRef.current.setPaintProperty(
          SHADOW_LAYER_ID,
          "fill-opacity",
          shadowComputation.shadowFeatureCount > 0 ? sceneLighting.shadowOpacity : 0
        );
      }
      console.log("Vyne shadow data updated", {
        shadowFeatureCount: shadowComputation.shadowFeatureCount,
        shadowPolygonCount: shadowComputation.shadowPolygonCount,
        shadowsDisabledReason: shadowComputation.shadowsDisabledReason,
        sceneLightingMode: sceneLighting.mode,
        shadowOpacity: sceneLighting.shadowOpacity
      });
    }

    const source = mapRef.current.getSource(BUILDING_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;

    if (!source) {
      return;
    }

    source.setData(buildingFeatureCollection);
    sourceUpdateCountRef.current += 1;
    console.log("Vyne building data updated", {
      sourceUpdateCount: sourceUpdateCountRef.current,
      featureCount: buildingFeatureCollection.features.length,
      loadedChunkCount: buildingSelection.loadedChunkCount
    });
  }, [
    buildingFeatureCollection,
    buildingSelection.loadedChunkCount,
    seasonMode,
    sceneLighting.mode,
    sceneLighting.shadowOpacity,
    shadowComputation.featureCollection,
    shadowComputation.shadowFeatureCount,
    shadowComputation.shadowPolygonCount,
    shadowComputation.shadowsDisabledReason,
    treeFeatureCollection,
    treeVisualFeatureCollection
  ]);

  useEffect(() => {
    if (!mapRef.current) {
      return;
    }

    const source = mapRef.current.getSource(SUN_DIRECTION_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;

    if (!source) {
      return;
    }

    source.setData(sunDirectionFeatureCollection);
  }, [sunDirectionFeatureCollection]);

  async function handleSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedQuery = searchQuery.trim();

    if (!trimmedQuery) {
      return;
    }

    setIsSearching(true);
    setSearchMessage("");

    try {
      const result = await geocodeAddress(trimmedQuery);

      if (!result) {
        setSearchMessage("Address not found.");
        return;
      }

      const nextPoint = {
        longitude: result.longitude,
        latitude: result.latitude
      };

      hasUserChosenLocationRef.current = true;
      setLocationViewSource("manual");
      setSelectedPoint(nextPoint);
      setSelectedLocationLabel(result.label);
      mapRef.current?.flyTo({
        center: [nextPoint.longitude, nextPoint.latitude],
        zoom: Math.max(mapRef.current.getZoom(), 15),
        essential: true
      });
    } catch {
      setSearchMessage("Address not found.");
    } finally {
      setIsSearching(false);
    }
  }

  async function handleDownloadPdfReport() {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({
      unit: "pt",
      format: "letter"
    });

    const reportTitle = "Sun Report";
    const scoreText = `${sunReportSummary.sunScoreTenPoint} / 10 (${sunReportSummary.scoreLabel})`;
    const lines = [
      `Address: ${propertyLocationLabel || "Selected location"}`,
      `Date: ${selectedDateLabel || "Selected day"}`,
      `Time: ${selectedTime || "Selected time"}`,
      `Sun Score: ${scoreText}`,
      `Status: ${currentSunStatus.label || "Sun conditions available after search."}`,
      `Today: ${compactSummaryLine || "Sun conditions vary through the day."}`,
      `Takeaway: ${compactTakeawayLine || "Midday usually offers the strongest light."}`
    ];

    let cursorY = 42;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text(reportTitle, 40, cursorY);

    cursorY += 26;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);

    for (const line of lines) {
      const wrappedLine = doc.splitTextToSize(line, 530);
      doc.text(wrappedLine, 40, cursorY);
      cursorY += wrappedLine.length * 16 + 4;
    }

    doc.save(pdfReportFileName);
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-white">
      <div ref={containerRef} className="h-full w-full" style={{ filter: sceneLighting.mapFilter }} />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundColor: sceneLighting.tintColor,
          opacity: sceneLighting.tintOpacity
        }}
      />
      {/* Stable visible overlay mount; refactor carefully to avoid hiding the map UI again. */}
      <div
        style={{
          position: "fixed",
          top: 16,
          right: 16,
          zIndex: 999998,
          width: "320px",
          maxHeight: "calc(100vh - 32px)",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          pointerEvents: "auto"
        }}
      >
      <form onSubmit={handleSearch} className="w-full rounded-2xl bg-white p-3 text-sm text-slate-700 shadow-lg ring-1 ring-slate-200">
        <div className="mb-3">
          <div className="vyne-kicker text-[10px] tracking-[0.2em] text-slate-500">Property Search</div>
          <div className="mt-1 text-[13px] leading-5 text-slate-600">
            Search a property to review sunlight, shade, and the strongest window of the day.
          </div>
        </div>
        <div className="flex gap-2">
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search a Toronto address"
            className="vyne-input min-w-0 flex-1 rounded-xl border-slate-300 px-3 py-2 text-sm text-slate-700 outline-none ring-1 ring-slate-200 hover:border-slate-400"
          />
          <button
            type="submit"
            disabled={isSearching}
            className="vyne-pill-dark px-4 py-2 text-[13px] font-semibold tracking-[0.01em] disabled:cursor-not-allowed disabled:bg-slate-400"
          >
            {isSearching ? "..." : "Search"}
          </button>
        </div>
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => requestBrowserGeolocation({ userInitiated: true })}
            disabled={isLocating}
            className="vyne-pill-soft px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.02em] disabled:cursor-not-allowed disabled:text-slate-400"
          >
            {isLocating ? "Locating..." : "Use my location"}
          </button>
        </div>
        {searchMessage ? <div className="mt-2 text-sm text-rose-700">{searchMessage}</div> : null}
      </form>
      <div className="w-full shrink-0 rounded-2xl bg-white p-3 text-sm text-slate-700 shadow-lg ring-1 ring-slate-200">
        <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
          <div className="flex items-start justify-between gap-2.5">
            <div>
              <div className="vyne-kicker text-[10px] tracking-[0.2em] text-slate-500">
                Date & Time
              </div>
              <div className="mt-1 text-base font-semibold leading-5 text-slate-950">{selectedDateTimeLabel}</div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const rounded = getRoundedCurrentLocalDateTime();
                  setSelectedDate(rounded.date);
                  setSelectedTime(rounded.time);
                }}
                className="vyne-pill-dark px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.02em]"
              >
                Now
              </button>
              <button
                type="button"
                onClick={() => setSelectedTime("12:00")}
                className="vyne-pill-soft px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.02em]"
              >
                Noon
              </button>
            </div>
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            <label className="block">
              <div className="vyne-kicker mb-1 text-[10px] tracking-[0.18em] text-slate-500">Date</div>
              <input
                type="date"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
                className="vyne-input w-full rounded-xl px-3 py-2 text-sm text-slate-700 outline-none"
              />
            </label>
            <label className="block">
              <div className="vyne-kicker mb-1 text-[10px] tracking-[0.18em] text-slate-500">Time</div>
              <input
                type="time"
                value={selectedTime}
                onChange={(event) => setSelectedTime(event.target.value)}
                className="vyne-input w-full rounded-xl px-3 py-2 text-sm text-slate-700 outline-none"
              />
            </label>
          </div>
          <div className="mt-3 rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
            <div className="mb-1.5 vyne-kicker text-[10px] tracking-[0.18em] text-slate-500">Time of day</div>
            <input
              type="range"
              min={0}
              max={24 * 60 - SAMPLE_INTERVAL_MINUTES}
              step={SAMPLE_INTERVAL_MINUTES}
              value={selectedTimeMinutes}
              onChange={(event) => setSelectedTime(sliderValueToTime(Number(event.target.value)))}
              className="w-full accent-amber-300"
            />
            <div className="mt-1.5 flex items-center justify-between text-[10px] font-medium tracking-[0.01em] text-slate-500">
              <span>12:00 AM</span>
              <span>12:00 PM</span>
              <span>11:30 PM</span>
            </div>
          </div>
        </div>
        <div className="mt-3 rounded-2xl bg-white p-3.5 text-slate-900 shadow-lg ring-1 ring-slate-200">
          <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">Sun Report</div>
          <div className="mt-1.5 break-words text-sm font-medium leading-5 text-slate-800">{propertyLocationLabel}</div>

          <div className="mt-3 flex items-stretch gap-2.5">
            <div className="min-w-0 flex-1 rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
              <div className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${sunReportStatusClassName}`}>
                {currentSunStatus.label}
              </div>
              <div className="mt-2 text-[15px] font-semibold leading-5 text-slate-950">{statusSummaryLine}</div>
            </div>
            <div className="shrink-0 rounded-2xl bg-gradient-to-b from-amber-50 to-amber-100 px-3 py-2.5 text-right shadow-sm ring-1 ring-amber-200/80">
              <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-700">Sun Score</div>
              <div className="mt-1.5 text-[2rem] font-semibold leading-none text-slate-900">
                {sunReportSummary.sunScoreTenPoint}
                <span className="ml-1 text-sm font-medium text-slate-500">/ 10</span>
              </div>
              <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-700">
                {sunReportSummary.scoreLabel}
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-xl bg-slate-50 px-3 py-3 ring-1 ring-slate-200">
            <div className="text-sm leading-6 text-slate-800">
              <span className="mr-1 font-semibold text-slate-600">Today:</span> {compactSummaryLine}
            </div>
            <div className="mt-2 text-sm leading-6 text-slate-800">
              <span className="mr-1 font-semibold text-slate-600">Takeaway:</span> {compactTakeawayLine}
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadPdfReport}
            className="mt-2.5 flex w-full cursor-pointer items-center justify-center rounded-xl bg-white px-4 py-2.5 text-[13px] font-semibold tracking-[0.01em] text-slate-900 ring-1 ring-slate-200 transition-colors duration-150 hover:bg-gray-100 active:scale-[0.99]"
          >
            Download PDF Report
          </button>
        </div>
        <details className="mt-3 rounded-xl bg-white/95 p-3 ring-1 ring-slate-200">
          <summary className="cursor-pointer list-none text-sm font-semibold text-slate-900">
            More details
          </summary>
          <div className="mt-3 border-t border-slate-200 pt-3">
            <div className="hidden">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Sun Report
          </div>
          <div className="mt-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                  Summary
                </div>
                <div className="mt-2 text-base font-semibold leading-6 text-slate-900">
                  {sunReportSummary.summaryStatement}
                </div>
                <div className="mt-2 text-sm text-slate-600">{propertyLocationLabel}</div>
              </div>
              <div className="shrink-0 rounded-2xl bg-amber-50 px-3 py-2 text-right ring-1 ring-amber-200">
                <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-700">
                  Sun Score
                </div>
                <div className="mt-1 text-2xl font-semibold leading-none text-slate-900">
                  {sunReportSummary.sunScoreTenPoint}
                  <span className="ml-1 text-sm font-medium text-slate-500">/ 10</span>
                </div>
                <div className="mt-1 text-xs font-medium text-amber-800">{sunReportSummary.scoreLabel}</div>
              </div>
            </div>
          </div>
          <div className="mt-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Key Metrics
          </div>
          <div className="mt-2 grid gap-2 text-sm text-slate-700">
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Selected date</span>
              <span className="text-right font-medium text-slate-900">{selectedDateLabel}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Current sunlight status</span>
              <span className="text-right font-medium text-slate-900">{currentSunStatus.label}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Estimated direct sunlight</span>
              <span className="text-right font-medium text-slate-900">
                {daylightEstimate.directSunHours.toFixed(1)} hours
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Estimated filtered sunlight</span>
              <span className="text-right font-medium text-slate-900">
                {daylightEstimate.filteredSunHours.toFixed(1)} hours
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Estimated obstructed daylight</span>
              <span className="text-right font-medium text-slate-900">
                {daylightEstimate.obstructedDaylightHours.toFixed(1)} hours
              </span>
            </div>
          </div>
          <div className="mt-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Best Time
          </div>
          <div className="mt-2 grid gap-1.5 text-sm text-slate-700">
            <div>
              <span className="font-medium text-slate-900">Best sunlight window:</span>{" "}
              {sunReportSummary.hasMeaningfulDirectSunWindow
                ? sunReportSummary.bestSunlightWindow
                : "No strong direct-sun period identified for this day"}
            </div>
            <div>
              <span className="font-medium text-slate-900">Most shaded window:</span>{" "}
              {sunReportSummary.mostObstructedWindow}
            </div>
          </div>
          <div className="mt-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Notes
          </div>
          <div className="mt-2 text-xs leading-5 text-slate-500">
            Estimate based on sun position, modeled Toronto building footprints, and current canopy filtering.
          </div>
        </div>
        <div className="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
          Selected Date & Time
        </div>
        <div className="mt-2 text-sm font-medium text-slate-900">{selectedDateTimeLabel}</div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <div className="mb-1 text-xs font-medium text-slate-500">Date</div>
            <input
              type="date"
              value={selectedDate}
              onChange={(event) => setSelectedDate(event.target.value)}
              className="w-full rounded border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400"
            />
          </label>
          <label className="block">
            <div className="mb-1 text-xs font-medium text-slate-500">Time</div>
            <input
              type="time"
              value={selectedTime}
              onChange={(event) => setSelectedTime(event.target.value)}
              className="w-full rounded border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400"
            />
          </label>
        </div>
        <div className="mt-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium text-slate-500">Time of day</div>
            <div className="text-sm font-medium text-slate-900">{formatTimeLabel(selectedTime)}</div>
          </div>
          <div className="mt-2 text-xs text-slate-500">Scrub through the day</div>
          <input
            type="range"
            min={0}
            max={1439}
            step={15}
            value={selectedTimeMinutes}
            onChange={(event) => setSelectedTime(sliderValueToTime(Number(event.target.value)))}
            className="mt-3 w-full accent-slate-900"
            aria-label="Time of day"
          />
          <div className="mt-2 flex justify-between text-[11px] text-slate-500">
            <span>6 AM</span>
            <span>12 PM</span>
            <span>6 PM</span>
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => {
              const roundedNow = getRoundedCurrentLocalDateTime();
              setSelectedDate(roundedNow.date);
              setSelectedTime(roundedNow.time);
            }}
            className="rounded bg-slate-100 px-3 py-2 text-sm text-slate-700"
          >
            Now
          </button>
          <button
            type="button"
            onClick={() => setSelectedTime("12:00")}
            className="rounded bg-slate-100 px-3 py-2 text-sm text-slate-700"
          >
            Noon
          </button>
        </div>
            </div>
          </div>
        <div className="mt-4 border-t border-slate-200 pt-3">
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Season
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Tree canopy filtering changes with leaf-on versus leaf-off conditions.
          </div>
          <div className="mt-3 inline-flex rounded-lg bg-slate-100 p-1">
            {(["leaf-on", "leaf-off"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSeasonMode(mode)}
                className={`rounded-md px-3 py-1.5 text-sm ${
                  seasonMode === mode ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                }`}
              >
                {mode === "leaf-on" ? "Leaf-on" : "Leaf-off"}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4 border-t border-slate-200 pt-3">
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Current Moment
          </div>
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div
              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${currentSunStatus.badgeClassName}`}
            >
              {currentSunStatus.label}
            </div>
            <div className="mt-3 text-sm font-medium text-slate-900">{currentSunStatus.label}</div>
            <div className="mt-2 text-sm leading-6 text-slate-700">
              {currentSunStatus.explanation}
            </div>
            {currentSunStatus.blockingBuildingId ? (
              <div className="mt-2 text-sm text-slate-700">
                Current blocking building: {currentSunStatus.blockingBuildingId}
              </div>
            ) : null}
            {currentMomentBlockingBuildings.length === 0 && currentMomentTreeImpact.isFiltered ? (
              <div className="mt-2 text-sm text-slate-700">
                Tree canopy affecting sun path: {currentMomentTreeImpact.intersectingTrees.length} canopy area
                {currentMomentTreeImpact.intersectingTrees.length === 1 ? "" : "s"}
              </div>
            ) : null}
            <div className="mt-2 text-xs text-slate-500">
              Based on building footprints plus season-aware tree canopy filtering.
            </div>
          </div>
        </div>
        <div className="mt-4 border-t border-slate-200 pt-3">
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Day Summary
          </div>
          <div className="mt-2 text-xs text-slate-500">Sun exposure across the day</div>
          <div className="mt-3">
            <div className="relative flex h-4 overflow-hidden rounded-full border border-slate-200 bg-slate-100">
              {daySamples.map((sample) => {
                const colorClassName =
                  sample.status === "Direct sun likely"
                    ? "bg-emerald-400"
                    : sample.status === "Sun filtered by trees"
                      ? "bg-amber-300"
                    : sample.status === "Sun likely obstructed"
                      ? "bg-rose-400"
                      : "bg-slate-300";

                return (
                  <div
                    key={sample.time}
                    className={`${colorClassName} h-full flex-1`}
                    title={`${formatTimeLabel(sample.time)} — ${sample.status}`}
                  />
                );
              })}
              <div
                className="pointer-events-none absolute bottom-[-2px] top-[-2px] w-[2px] -translate-x-1/2 rounded bg-slate-900"
                style={{
                  left: `${((currentSampleIndex + 0.5) / daySamples.length) * 100}%`
                }}
              />
            </div>
            <div className="mt-2 flex justify-between text-[11px] text-slate-500">
              <span>Morning</span>
              <span>Noon</span>
              <span>Evening</span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-1 text-xs text-slate-600">
              <div>Green: direct sun likely</div>
              <div>Amber: sun filtered by trees</div>
              <div>Red: sun likely obstructed</div>
              <div>Gray: sun below horizon</div>
            </div>
          </div>
        </div>
        <div className="mt-4 border-t border-slate-200 pt-3">
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Solar Position
          </div>
          <div className="mt-2 text-sm text-slate-900">
            {sunPosition.isAboveHorizon ? "Sun above horizon" : "Sun below horizon"}
          </div>
          <div className="mt-2 text-sm text-slate-700">
            Altitude: {sunPosition.altitudeDegrees.toFixed(1)}°
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Azimuth: {sunPosition.azimuthDegrees.toFixed(1)}°
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Direction: {sunPosition.directionLabel}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Scene mode: {sceneLighting.mode}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Scene brightness: {sceneLighting.brightnessFactor.toFixed(2)}x
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Solar position for the selected point and time.
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {sunPosition.isAboveHorizon
              ? "Current sun direction shown on map."
              : "Sun below horizon, so the sun-direction line is hidden."}
          </div>
        </div>
        <div className="mt-4 border-t border-slate-200 pt-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
              Shadows
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={showShadows}
                onChange={(event) => setShowShadows(event.target.checked)}
              />
              Show shadows
            </label>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Projected building shadow approximation only. Trees, terrain, and facade detail are not yet included.
          </div>
          <div className="mt-2 text-sm text-slate-700">
            Shadow feature count: {shadowComputation.shadowFeatureCount}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Shadow polygon count: {shadowComputation.shadowPolygonCount}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Shadow sun altitude: {sunPosition.altitudeDegrees.toFixed(1)}°
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Shadow sun azimuth: {sunPosition.azimuthDegrees.toFixed(1)}°
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Shadow opacity: {sceneLighting.shadowOpacity.toFixed(2)}
          </div>
          {shadowComputation.shadowsDisabledReason ? (
            <div className="mt-1 text-xs text-slate-500">
              Shadows inactive: {shadowComputation.shadowsDisabledReason}
            </div>
          ) : null}
        </div>
        <div className="mt-4 border-t border-slate-200 pt-3">
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Daily Estimate
          </div>
          <div className="mt-2 text-sm text-slate-700">
            Estimated daylight hours: {daylightEstimate.daylightHours.toFixed(1)}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Estimated direct sun hours: {daylightEstimate.directSunHours.toFixed(1)}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Estimated filtered sun hours: {daylightEstimate.filteredSunHours.toFixed(1)}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Estimated obstructed daylight hours: {daylightEstimate.obstructedDaylightHours.toFixed(1)}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            MVP sunlight score: {daylightEstimate.sunlightScore} / 100
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Daylight level: {daylightEstimate.qualitativeLabel}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Nearby buildings considered: {daylightEstimate.buildingsConsidered}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Nearby tree canopies considered: {daylightEstimate.treesConsidered}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Tree canopy source: {treeSelection.sourceName}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Tree source type: {treeSelection.sourceType}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Canopy loader mode: {treeLoaderModeLabel}
          </div>
          <div className="mt-1 text-sm text-slate-700">Season mode: {seasonMode}</div>
          <div className="mt-1 text-sm text-slate-700">
            Tree coverage in current viewport: {hasTreeCoverageInView ? "yes" : "no"}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Current blocker building: {currentMomentBlockingBuildings[0]?.id ?? "None"}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Tree filtering active now: {currentMomentTreeImpact.isFiltered ? "yes" : "no"}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Active tree impact count: {currentMomentTreeImpact.intersectingTrees.length}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Building source: {buildingSelection.sourceName}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Preferred source for selected point: {preferredBuildingSource === "toronto" ? "Toronto" : "Overture"}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Source type: {buildingSelection.sourceType}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Preferred citywide source: Toronto 3D Massing
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Active source matches Toronto 3D Massing: {isToronto3DMassingSource ? "yes" : "no"}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Requested loader mode: {BUILDING_LOADER_MODE.toUpperCase()}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Active loader mode: {loaderModeLabel}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Geolocation status: {geolocationStatus}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Current view source: {locationViewSource}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Loading strategy: {buildingSelection.loadingStrategy}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Full Toronto runtime data detected: {isFullTorontoRuntimeDetected ? "yes" : "no"}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Real buildings loaded for current view:{" "}
            {resolvedLoaderMode === "real-manifest" && buildingSelection.buildings.length > 0
              ? "yes"
              : "no"}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Loaded buildings in active runtime source: {loadedBuildingCount}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Valid-height building count: {validHeightBuildingCount}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Height range: {buildingHeightStats.minHeightMeters.toFixed(1)} m - {buildingHeightStats.maxHeightMeters.toFixed(1)} m
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Average height: {buildingHeightStats.averageHeightMeters.toFixed(1)} m
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Active loaded buildings in view: {buildingSelection.buildings.length}
          </div>
          <div className="mt-1 text-sm text-slate-700">
            Runtime delivery format: {ACTIVE_BUILDING_RUNTIME_DELIVERY_FORMAT}
          </div>
          {buildingSelection.heightSourceSummary ? (
            <>
              <div className="mt-1 text-xs text-slate-500">
                Overture explicit heights: {buildingSelection.heightSourceSummary.explicitHeightCount}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Overture derived floor heights: {buildingSelection.heightSourceSummary.derivedFloorCount}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Overture skipped missing heights: {buildingSelection.heightSourceSummary.skippedMissingHeightCount}
              </div>
            </>
          ) : null}
          {buildingSelection.runtimeBasePath ? (
            <div className="mt-1 text-xs text-slate-500">
              Runtime base path: {buildingSelection.runtimeBasePath}
            </div>
          ) : null}
          {buildingSelection.runtimeManifestPath ? (
            <div className="mt-1 text-xs text-slate-500">
              Manifest path: {buildingSelection.runtimeManifestPath}
            </div>
          ) : null}
          {buildingSelection.queryBounds ? (
            <div className="mt-1 text-xs text-slate-500">
              Building query bbox: {buildingSelection.queryBounds.south.toFixed(4)}, {buildingSelection.queryBounds.west.toFixed(4)} to{" "}
              {buildingSelection.queryBounds.north.toFixed(4)}, {buildingSelection.queryBounds.east.toFixed(4)}
            </div>
          ) : null}
          <div className="mt-1 text-sm text-slate-700">
            Loaded chunks: {buildingSelection.loadedChunkCount} / {buildingSelection.totalChunkCount}
          </div>
          {viewportCenter ? (
            <div className="mt-1 text-xs text-slate-500">
              Viewport center: {viewportCenter.latitude.toFixed(4)}, {viewportCenter.longitude.toFixed(4)}
            </div>
          ) : null}
          <div className="mt-1 text-xs text-slate-500">
            Active chunk ids: {buildingSelection.loadedChunkIds.join(", ")}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Map source feature count: {buildingFeatureCollection.features.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Tree feature count loaded: {treeSelection.loadedTreeCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Loaded canopy chunks: {treeSelection.loadedChunkCount} / {treeSelection.totalChunkCount}
          </div>
          {treeSelection.runtimeBasePath ? (
            <div className="mt-1 text-xs text-slate-500">
              Canopy runtime base path: {treeSelection.runtimeBasePath}
            </div>
          ) : null}
          {treeSelection.runtimeManifestPath ? (
            <div className="mt-1 text-xs text-slate-500">
              Canopy manifest path: {treeSelection.runtimeManifestPath}
            </div>
          ) : null}
          <div className="mt-1 text-xs text-slate-500">
            Active canopy chunk ids: {treeSelection.loadedChunkIds.join(", ")}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Rendered visual tree count: {treeVisualFeatureCollection.features.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Tree sample areas: {TREE_SAMPLE_COVERAGE_AREAS.join(", ")}
          </div>
          <div className="mt-2 text-xs text-slate-500">{loaderStatusNote}</div>
          <div className="mt-1 text-xs text-slate-500">{treeLoaderStatusNote}</div>
          <div className="mt-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Map Legend
          </div>
          <div className="mt-2 text-xs text-slate-600">Black marker: selected property</div>
          <div className="mt-1 text-xs text-slate-600">Light slate extrusions: surrounding Toronto buildings</div>
          <div className="mt-1 text-xs text-slate-600">Blue-gray extrusions: nearby buildings considered now</div>
          <div className="mt-1 text-xs text-slate-600">Blue extrusions: current likely blockers</div>
          <div className="mt-1 text-xs text-slate-600">
            {seasonMode === "leaf-on" ? "Green crown markers" : "Olive crown markers"}: visual trees
          </div>
          <div className="mt-1 text-xs text-slate-600">Amber crown markers: trees currently filtering sun</div>
          <div className="mt-1 text-xs text-slate-600">Soft dark fill: projected ground shadows</div>
          <div className="mt-1 text-xs text-slate-600">Amber line: current sun direction</div>
          <div className="mt-2 text-xs text-slate-500">
            3D buildings currently shown are real buildings from the active loaded source only.
          </div>
          {!isFullTorontoCanopyRuntimeDetected ? (
            <div className="mt-2 text-xs text-amber-700">
              Tree canopy currently available only in sample areas.
            </div>
          ) : null}
          {!isFullTorontoRuntimeDetected ? (
            <div className="mt-2 text-xs text-amber-700">
              Full Toronto runtime output is not active yet. The app is using a fallback runtime
              source or the local demo loader.
            </div>
          ) : null}
          <div className="mt-2 text-xs text-slate-500">
            The building loader is structured for future chunked GeoJSON, vector tiles, or PMTiles
            instead of one citywide browser file.
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Next Toronto-wide step: swap the local chunk registry for processed Toronto 3D Massing
            chunks or tiled delivery with the same normalized fields.
          </div>
          <div className="mt-2 text-xs text-slate-500">
            MVP estimate uses building footprints as hard blockers and tree canopy as partial
            seasonal filtering. Trees use simple canopy transmission, not detailed species or LiDAR geometry.
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Tree canopy polygons remain the hidden analysis layer; the visible crowns are separate lightweight presentation markers.
          </div>
          </div>
        </details>
      </div>
      </div>
    </div>
  );
}

function syncViewportBounds(map: maplibregl.Map) {
  const bounds = map.getBounds();

  return {
    west: bounds.getWest(),
    south: bounds.getSouth(),
    east: bounds.getEast(),
    north: bounds.getNorth()
  };
}
