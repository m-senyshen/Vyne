export const TORONTO_VIEW_STATE = {
  longitude: -79.3832,
  latitude: 43.6532,
  zoom: 15.5,
  pitch: 52,
  bearing: -18
};

export const MAP_STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

export const TORONTO_TIME_ZONE_LABEL = "Toronto, ON";

export type PropertyPoint = {
  longitude: number;
  latitude: number;
};

export const SAMPLE_PROPERTY = {
  name: "Sample Property",
  address: "100 Queen St W, Toronto, ON",
  longitude: -79.3841,
  latitude: 43.6536
} satisfies PropertyPoint & {
  name: string;
  address: string;
};
