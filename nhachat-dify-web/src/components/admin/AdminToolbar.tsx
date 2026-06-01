"use client";

import { useEffect, useState } from "react";
import { Search, RefreshCw, X } from "lucide-react";
import { timeAgo } from "@/lib/format-time";

export type DateRange = "today" | "7d" | "all";

interface AdminToolbarProps {
  search: string;
  onSearchChange: (s: string) => void;
  dateRange: DateRange;
  onDateRangeChange: (r: DateRange) => void;
  deviceFilter: string | null;
  onClearDeviceFilter: () => void;
  onRefresh: () => void;
  lastFetchedAt: Date | null;
  loading: boolean;
}

export function AdminToolbar({
  search,
  onSearchChange,
  dateRange,
  onDateRangeChange,
  deviceFilter,
  onClearDeviceFilter,
  onRefresh,
  lastFetchedAt,
  loading,
}: AdminToolbarProps) {
  const [, setTick] = useState(0);

  // Tick every 10s so the "updated Ns ago" label refreshes without re-fetching.
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 10_000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="mb-4 md:mb-6">
      <div className="flex flex-col md:flex-row gap-2 md:items-center">
        <div className="relative flex-1 min-w-0">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-text-muted pointer-events-none"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search first user message…"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-brand-border rounded-lg focus:outline-none focus:border-brand-red transition-colors"
          />
        </div>

        <DateRangeControl value={dateRange} onChange={onDateRangeChange} />

        <button
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-brand-text-muted bg-white border border-brand-border rounded-lg hover:border-brand-red hover:text-brand-red transition-colors disabled:opacity-50"
          title="Refresh"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          <span className="hidden sm:inline">
            {lastFetchedAt ? `updated ${timeAgo(lastFetchedAt)}` : "Refresh"}
          </span>
        </button>
      </div>

      {deviceFilter && (
        <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-brand-red/5 border border-brand-red/20 text-xs text-brand-red">
          <span className="opacity-70">Filtered by device</span>
          <span className="font-mono font-medium">{deviceFilter.slice(0, 8)}…</span>
          <button
            onClick={onClearDeviceFilter}
            className="ml-1 -mr-1 p-0.5 rounded-full hover:bg-brand-red/10 transition-colors"
            title="Clear device filter"
          >
            <X size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

function DateRangeControl({
  value,
  onChange,
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
}) {
  const options: { key: DateRange; label: string }[] = [
    { key: "today", label: "Today" },
    { key: "7d", label: "7 days" },
    { key: "all", label: "All" },
  ];
  return (
    <div className="inline-flex bg-white border border-brand-border rounded-lg p-0.5">
      {options.map((opt) => {
        const active = value === opt.key;
        return (
          <button
            key={opt.key}
            onClick={() => onChange(opt.key)}
            className={
              "px-3 py-1.5 text-xs font-medium rounded-md transition-colors " +
              (active
                ? "bg-brand-red text-white shadow-sm"
                : "text-brand-text-muted hover:text-brand-red")
            }
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
