import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import type { BuildingViewportSelection } from "@/lib/buildings/loaders";
import { OVERTURE_QUERY_CACHE_TTL_MS } from "@/lib/buildings/overture-config";
import { getBoundsAroundPoint } from "@/lib/buildings/source-priority";

const execFileAsync = promisify(execFile);
const responseCache = new Map<
  string,
  {
    expiresAt: number;
    payload: BuildingViewportSelection;
  }
>();

export const runtime = "nodejs";

function classifyOvertureError(message: string) {
  const normalized = message.toLowerCase();

  if (
    normalized.includes("overturemaps cli is not available") ||
    normalized.includes("no such file or directory")
  ) {
    return "missing_cli";
  }

  if (normalized.includes("network") || normalized.includes("timed out") || normalized.includes("connection")) {
    return "network_failure";
  }

  if (normalized.includes("provide west/south/east/north")) {
    return "invalid_query";
  }

  if (normalized.includes("json")) {
    return "invalid_response";
  }

  return "query_failed";
}

function toFiniteNumber(value: string | null) {
  if (!value) {
    return null;
  }

  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function getCacheKey(bounds: {
  west: number;
  south: number;
  east: number;
  north: number;
}) {
  return [bounds.west, bounds.south, bounds.east, bounds.north].map((value) => value.toFixed(5)).join(":");
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const west = toFiniteNumber(url.searchParams.get("west"));
  const south = toFiniteNumber(url.searchParams.get("south"));
  const east = toFiniteNumber(url.searchParams.get("east"));
  const north = toFiniteNumber(url.searchParams.get("north"));
  const centerLat = toFiniteNumber(url.searchParams.get("centerLat"));
  const centerLng = toFiniteNumber(url.searchParams.get("centerLng"));
  const radiusMeters = toFiniteNumber(url.searchParams.get("radiusMeters"));
  const bounds =
    west !== null && south !== null && east !== null && north !== null
      ? { west, south, east, north }
      : centerLat !== null && centerLng !== null
        ? getBoundsAroundPoint(
            {
              latitude: centerLat,
              longitude: centerLng
            },
            radiusMeters ?? 700
          )
        : null;

  if (!bounds) {
    return NextResponse.json(
      {
        error: "Provide west/south/east/north or centerLat/centerLng for the Overture buildings query."
      },
      {
        status: 400
      }
    );
  }

  const cacheKey = getCacheKey(bounds);
  const cachedResult = responseCache.get(cacheKey);

  if (cachedResult && cachedResult.expiresAt > Date.now()) {
    return NextResponse.json(cachedResult.payload);
  }

  try {
    const scriptPath = `${process.cwd()}\\scripts\\query_overture_buildings.py`;
    console.info("Vyne Overture query started", {
      bounds
    });
    const { stdout } = await execFileAsync("python", [
      scriptPath,
      "--west",
      String(bounds.west),
      "--south",
      String(bounds.south),
      "--east",
      String(bounds.east),
      "--north",
      String(bounds.north)
    ]);
    const normalizedResult = JSON.parse(stdout.trim()) as {
      sourceName: string;
      sourceType: "overture-bbox-query";
      buildings: BuildingViewportSelection["buildings"];
      queryBounds: BuildingViewportSelection["queryBounds"];
      heightSourceSummary: NonNullable<BuildingViewportSelection["heightSourceSummary"]>;
    };

    const payload: BuildingViewportSelection = {
      sourceName: normalizedResult.sourceName,
      sourceType: normalizedResult.sourceType,
      loadingStrategy: "server-bbox-query",
      buildings: normalizedResult.buildings,
      queryBounds: normalizedResult.queryBounds,
      heightSourceSummary: normalizedResult.heightSourceSummary,
      runtimeBasePath: "/api/buildings/overture",
      runtimeManifestPath: null,
      loadedChunkIds: [cacheKey],
      loadedChunkCount: 1,
      totalChunkCount: 1
    };

    responseCache.set(cacheKey, {
      expiresAt: Date.now() + OVERTURE_QUERY_CACHE_TTL_MS,
      payload
    });

    console.info("Vyne Overture query completed", {
      bounds,
      buildingCount: payload.buildings.length,
      explicitHeightCount: payload.heightSourceSummary?.explicitHeightCount ?? 0,
      derivedFloorCount: payload.heightSourceSummary?.derivedFloorCount ?? 0,
      skippedMissingHeightCount: payload.heightSourceSummary?.skippedMissingHeightCount ?? 0
    });

    return NextResponse.json(payload);
  } catch (error) {
    const message =
      error instanceof Error
        ? `${error.message}`
        : "Unknown Overture Buildings query failure.";
    const stderr =
      error && typeof error === "object" && "stderr" in error ? String(error.stderr ?? "") : "";
    const stdout =
      error && typeof error === "object" && "stdout" in error ? String(error.stdout ?? "") : "";
    const errorKind = classifyOvertureError(`${message}\n${stderr}\n${stdout}`);

    console.error("Vyne Overture query failed", {
      bounds,
      errorKind,
      message,
      stderr,
      stdout
    });

    return NextResponse.json(
      {
        error: message,
        errorKind,
        details: process.env.NODE_ENV === "development" ? {
          stderr,
          stdout,
          bounds
        } : undefined
      },
      {
        status: 502
      }
    );
  }
}
