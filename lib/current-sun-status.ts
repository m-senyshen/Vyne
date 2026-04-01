type CurrentSunStatus = {
  label: "Direct sun likely" | "Sun filtered by trees" | "Sun likely obstructed" | "Sun below horizon";
  explanation: string;
  badgeClassName: string;
  blockingBuildingId: string | null;
};

export function getCurrentSunStatus(options: {
  isAboveHorizon: boolean;
  blockingBuildingId?: string | null;
  isTreeFiltered?: boolean;
  seasonMode?: "leaf-on" | "leaf-off";
  treeCount?: number;
}): CurrentSunStatus {
  if (!options.isAboveHorizon) {
    return {
      label: "Sun below horizon",
      explanation: "The selected time is outside daylight hours for this location.",
      badgeClassName: "bg-slate-200 text-slate-700",
      blockingBuildingId: null
    };
  }

  if (options.blockingBuildingId) {
    return {
      label: "Sun likely obstructed",
      explanation:
        "A nearby building footprint intersects the current sun path and is likely blocking direct light.",
      badgeClassName: "bg-rose-100 text-rose-700",
      blockingBuildingId: options.blockingBuildingId
    };
  }

  if (options.isTreeFiltered) {
    return {
      label: "Sun filtered by trees",
      explanation: `Nearby canopy is softening direct light in ${options.seasonMode === "leaf-off" ? "leaf-off" : "leaf-on"} mode${options.treeCount ? ` across ${options.treeCount} canopy area${options.treeCount > 1 ? "s" : ""}` : ""}.`,
      badgeClassName: "bg-amber-100 text-amber-800",
      blockingBuildingId: null
    };
  }

  return {
    label: "Direct sun likely",
    explanation: "Sun is above the horizon and no nearby building footprint is blocking the current sun path.",
    badgeClassName: "bg-emerald-100 text-emerald-700",
    blockingBuildingId: null
  };
}
