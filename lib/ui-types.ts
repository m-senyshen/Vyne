export type SearchStatus = "idle" | "loading" | "success" | "error";

export type MapFocusRequest = {
  longitude: number;
  latitude: number;
  id: number;
};
