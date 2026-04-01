import type { PropertyPoint } from "@/lib/map-config";

type NominatimSearchResult = {
  display_name: string;
  lat: string;
  lon: string;
};

type NominatimReverseResult = {
  display_name?: string;
  address?: {
    house_number?: string;
    road?: string;
    pedestrian?: string;
    footway?: string;
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    suburb?: string;
  };
};

export type GeocodedAddress = PropertyPoint & {
  label: string;
};

function formatReverseGeocodedAddress(result: NominatimReverseResult) {
  const streetName =
    result.address?.road ?? result.address?.pedestrian ?? result.address?.footway ?? null;
  const streetAddress = [result.address?.house_number, streetName].filter(Boolean).join(" ");
  const locality =
    result.address?.city ??
    result.address?.town ??
    result.address?.village ??
    result.address?.municipality ??
    result.address?.suburb ??
    null;

  if (streetAddress && locality) {
    return `${streetAddress}, ${locality}`;
  }

  if (streetAddress) {
    return streetAddress;
  }

  if (result.display_name) {
    return result.display_name.split(",").slice(0, 2).join(",").trim();
  }

  return "Unknown address";
}

export async function geocodeAddress(query: string): Promise<GeocodedAddress | null> {
  const searchUrl = new URL("https://nominatim.openstreetmap.org/search");
  searchUrl.searchParams.set("format", "jsonv2");
  searchUrl.searchParams.set("limit", "1");
  searchUrl.searchParams.set("q", query);
  searchUrl.searchParams.set("countrycodes", "ca");

  // Lightweight MVP choice: use Nominatim's free-form search endpoint so the geocoder can be
  // replaced later without changing the sidebar or map interaction flow.
  const response = await fetch(searchUrl.toString(), {
    headers: {
      Accept: "application/json"
    }
  });

  if (!response.ok) {
    throw new Error("Search request failed.");
  }

  const results = (await response.json()) as NominatimSearchResult[];
  const firstResult = results[0];

  if (!firstResult) {
    return null;
  }

  return {
    label: firstResult.display_name,
    latitude: Number(firstResult.lat),
    longitude: Number(firstResult.lon)
  };
}

export async function getAddressFromLatLng(latitude: number, longitude: number) {
  const reverseUrl = new URL("https://nominatim.openstreetmap.org/reverse");
  reverseUrl.searchParams.set("format", "jsonv2");
  reverseUrl.searchParams.set("lat", String(latitude));
  reverseUrl.searchParams.set("lon", String(longitude));

  try {
    const response = await fetch(reverseUrl.toString(), {
      headers: {
        Accept: "application/json"
      }
    });

    if (!response.ok) {
      return "Unknown address";
    }

    const result = (await response.json()) as NominatimReverseResult;
    return formatReverseGeocodedAddress(result);
  } catch {
    return "Unknown address";
  }
}
