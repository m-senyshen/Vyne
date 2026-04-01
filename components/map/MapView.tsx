"use client";

import { PlainMap } from "@/components/map/PlainMap";
import type { PropertyPoint } from "@/lib/map-config";
import type { SunlightScoreResult } from "@/lib/sunlight-score";
import type { MapFocusRequest, SearchStatus } from "@/lib/ui-types";

type MapViewProps = {
  selectedDate: string;
  selectedTime: string;
  selectedDateTimeLabel: string;
  timeZoneLabel: string;
  selectedPropertyPoint: PropertyPoint;
  selectedPropertyLabel: string;
  selectedPropertyDescription: string;
  sunlightResult: SunlightScoreResult;
  searchStatus: SearchStatus;
  searchMessage: string;
  mapFocusRequest: MapFocusRequest | null;
  onDateChange: (value: string) => void;
  onTimeChange: (value: string) => void;
  onAddressSearch: (query: string) => Promise<void>;
  onApplyPreset: (date: string, time: string) => void;
  onResetDemoProperty: () => void;
  onSelectedPropertyPointChange: (value: PropertyPoint) => void;
};

export function MapView({
  selectedDate,
  selectedTime,
  selectedDateTimeLabel,
  timeZoneLabel,
  selectedPropertyPoint,
  selectedPropertyLabel,
  selectedPropertyDescription,
  sunlightResult,
  searchStatus,
  searchMessage,
  mapFocusRequest,
  onDateChange,
  onTimeChange,
  onAddressSearch,
  onApplyPreset,
  onResetDemoProperty,
  onSelectedPropertyPointChange
}: MapViewProps) {
  void selectedDate;
  void selectedTime;
  void selectedDateTimeLabel;
  void timeZoneLabel;
  void selectedPropertyPoint;
  void selectedPropertyLabel;
  void selectedPropertyDescription;
  void sunlightResult;
  void searchStatus;
  void searchMessage;
  void mapFocusRequest;
  void onDateChange;
  void onTimeChange;
  void onAddressSearch;
  void onApplyPreset;
  void onResetDemoProperty;
  void onSelectedPropertyPointChange;

  return (
    <PlainMap />
  );
}
