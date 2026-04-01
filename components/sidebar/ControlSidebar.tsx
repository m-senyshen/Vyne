"use client";

import { useState } from "react";
import { ControlField } from "@/components/sidebar/ControlField";
import { SummaryCard } from "@/components/sidebar/SummaryCard";
import { sliderValueToTime, timeToSliderValue } from "@/lib/date-time";
import type { PropertyPoint } from "@/lib/map-config";
import type { SunlightScoreResult } from "@/lib/sunlight-score";
import type { SearchStatus } from "@/lib/ui-types";

type ControlSidebarProps = {
  date: string;
  time: string;
  selectedDateTimeLabel: string;
  timeZoneLabel: string;
  selectedPropertyPoint: PropertyPoint;
  selectedPropertyLabel: string;
  selectedPropertyDescription: string;
  sunlightResult: SunlightScoreResult;
  searchStatus: SearchStatus;
  searchMessage: string;
  onDateChange: (value: string) => void;
  onTimeChange: (value: string) => void;
  onAddressSearch: (query: string) => Promise<void>;
  onApplyPreset: (date: string, time: string) => void;
  onResetDemoProperty: () => void;
};

export function ControlSidebar({
  date,
  time,
  selectedDateTimeLabel,
  timeZoneLabel,
  selectedPropertyPoint,
  selectedPropertyLabel,
  selectedPropertyDescription,
  sunlightResult,
  searchStatus,
  searchMessage,
  onDateChange,
  onTimeChange,
  onAddressSearch,
  onApplyPreset,
  onResetDemoProperty
}: ControlSidebarProps) {
  const sliderValue = timeToSliderValue(time);
  const [searchQuery, setSearchQuery] = useState("");
  const selectedTimeText = selectedDateTimeLabel.split(" at ")[1] ?? time;
  const sunlightScoreLabel =
    sunlightResult.sunlightScore === null ? "--" : String(sunlightResult.sunlightScore);
  const directSunLabel =
    sunlightResult.directSunHours === null
      ? "--"
      : `${sunlightResult.directSunHours.toFixed(1)} hours`;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedQuery = searchQuery.trim();

    if (!trimmedQuery) {
      return;
    }

    await onAddressSearch(trimmedQuery);
  }

  return (
    <aside className="flex h-full w-full flex-col gap-5 rounded-3xl border border-[color:var(--panel-border)] bg-[color:var(--panel)] p-4 shadow-[0_20px_45px_rgba(20,33,61,0.08)] backdrop-blur lg:overflow-y-auto xl:p-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[color:var(--accent)]">
          Demo Controls
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Vyne Sunlight Snapshot</h2>
        <p className="mt-2 text-sm leading-6 text-[color:var(--muted)]">
          Quick demo controls for comparing how a Toronto property may feel across time and season.
        </p>
      </div>

      <section className="rounded-3xl border border-[color:var(--panel-border)] bg-white/90 p-4 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[color:var(--accent)]">
          Find A Property
        </p>
        <form className="mt-3 space-y-3" onSubmit={handleSubmit}>
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search a Toronto address"
            className="w-full rounded-2xl border border-[color:var(--panel-border)] bg-white px-4 py-3 text-sm outline-none transition focus:border-[color:var(--accent)]"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="submit"
              disabled={searchStatus === "loading"}
              className="rounded-2xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
            >
              {searchStatus === "loading" ? "Searching..." : "Find Address"}
            </button>
            <button
              type="button"
              onClick={onResetDemoProperty}
              className="rounded-2xl border border-[color:var(--panel-border)] bg-white px-4 py-3 text-sm font-medium text-slate-900 transition hover:bg-slate-50"
            >
              Reset to Toronto demo property
            </button>
          </div>
        </form>
        {searchMessage ? (
          <p
            className={`mt-3 text-sm ${
              searchStatus === "error" ? "text-rose-700" : "text-[color:var(--muted)]"
            }`}
          >
            {searchMessage}
          </p>
        ) : null}
      </section>

      <section className="rounded-3xl bg-slate-950 p-4 text-white shadow-[0_18px_35px_rgba(15,23,42,0.2)]">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-white/60">
          Daily Sunlight Estimate
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <article className="rounded-2xl bg-white/8 p-3">
            <p className="text-[11px] uppercase tracking-[0.16em] text-white/60">Sunlight Score</p>
            <p className="mt-2 text-3xl font-semibold">{sunlightScoreLabel}</p>
          </article>
          <article className="rounded-2xl bg-white/8 p-3">
            <p className="text-[11px] uppercase tracking-[0.16em] text-white/60">Direct Sun</p>
            <p className="mt-2 text-3xl font-semibold">
              {sunlightResult.directSunHours === null ? "--" : sunlightResult.directSunHours.toFixed(1)}
            </p>
            <p className="text-xs text-white/60">
              {sunlightResult.directSunHours === null ? "temporarily offline" : "hours"}
            </p>
          </article>
        </div>
        <p className="mt-4 text-sm leading-6 text-white/76">{sunlightResult.explanation}</p>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SummaryCard
          eyebrow="Address Or Point"
          title={selectedPropertyLabel}
          description={`${selectedPropertyDescription} | ${selectedPropertyPoint.latitude.toFixed(5)}, ${selectedPropertyPoint.longitude.toFixed(5)}`}
        />
        <SummaryCard
          eyebrow="Date And Time"
          title={selectedDateTimeLabel}
          description={`${timeZoneLabel} local time`}
        />
        <SummaryCard
          eyebrow="Estimated Direct Sun"
          title={directSunLabel}
          description="Temporarily paused while the plain basemap is stabilized."
        />
        <SummaryCard
          eyebrow="Sunlight Score"
          title={sunlightResult.sunlightScore === null ? "--" : `${sunlightResult.sunlightScore} / 100`}
          description="Temporarily paused while the plain basemap is stabilized."
        />
      </section>

      <section className="rounded-3xl border border-[color:var(--panel-border)] bg-white/88 p-4 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[color:var(--accent)]">
              Demo Scenarios
            </p>
            <p className="mt-2 text-sm leading-6 text-[color:var(--muted)]">
              Use these presets to quickly show seasonal contrast on the same property.
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onApplyPreset("2026-06-21", "15:00")}
            className="rounded-2xl border border-[color:var(--panel-border)] bg-[#eef7f4] px-4 py-3 text-sm font-medium text-slate-900 transition hover:bg-[#e2f0eb]"
          >
            June 21 Afternoon
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset("2026-12-21", "09:00")}
            className="rounded-2xl border border-[color:var(--panel-border)] bg-[#f3f5fb] px-4 py-3 text-sm font-medium text-slate-900 transition hover:bg-[#e8ecf8]"
          >
            December 21 Morning
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-dashed border-[color:var(--panel-border)] bg-white/70 px-4 py-4">
        <p className="text-sm leading-6 text-[color:var(--muted)]">
          Sunlight scoring temporarily simplified while basemap is stabilized.
        </p>
      </section>

      <section className="rounded-3xl border border-[color:var(--panel-border)] bg-white/88 p-4 shadow-sm">
        <ControlField label="Date">
          <input
            type="date"
            value={date}
            onChange={(event) => onDateChange(event.target.value)}
            className="w-full rounded-2xl border border-[color:var(--panel-border)] bg-white px-4 py-3 text-sm outline-none transition focus:border-[color:var(--accent)]"
          />
        </ControlField>
        <div className="mt-4">
          <ControlField label="Time">
            <div className="space-y-3">
              <input
                type="range"
                min={0}
                max={1435}
                step={15}
                value={sliderValue}
                onChange={(event) => onTimeChange(sliderValueToTime(Number(event.target.value)))}
                className="w-full accent-[color:var(--accent)]"
              />
              <div className="flex items-center justify-between text-sm">
                <span className="text-[color:var(--muted)]">12:00 AM</span>
                <span className="rounded-full bg-slate-950 px-3 py-1 font-medium text-white">
                  {selectedTimeText}
                </span>
                <span className="text-[color:var(--muted)]">11:45 PM</span>
              </div>
            </div>
          </ControlField>
        </div>
        <div className="mt-4">
          <ControlField label="Exact Time">
            <input
              type="time"
              value={time}
              onChange={(event) => onTimeChange(event.target.value)}
              className="w-full rounded-2xl border border-[color:var(--panel-border)] bg-white px-4 py-3 text-sm outline-none transition focus:border-[color:var(--accent)]"
            />
          </ControlField>
        </div>
      </section>
    </aside>
  );
}
