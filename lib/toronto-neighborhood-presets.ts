import type { PropertyPoint } from "@/lib/map-config";

export type TorontoNeighborhoodPreset = {
  id: string;
  label: string;
  center: PropertyPoint;
  zoom?: number;
};

export const TORONTO_NEIGHBORHOOD_PRESETS: TorontoNeighborhoodPreset[] = [
  {
    id: "liberty-village",
    label: "Liberty Village",
    center: {
      longitude: -79.4194,
      latitude: 43.6383
    },
    zoom: 15.2
  },
  {
    id: "king-west",
    label: "King West",
    center: {
      longitude: -79.4001,
      latitude: 43.6456
    },
    zoom: 15.4
  },
  {
    id: "annex",
    label: "The Annex",
    center: {
      longitude: -79.4059,
      latitude: 43.6705
    },
    zoom: 15.1
  },
  {
    id: "yonge-eglinton",
    label: "Yonge & Eglinton",
    center: {
      longitude: -79.3982,
      latitude: 43.7063
    },
    zoom: 15.2
  }
];
