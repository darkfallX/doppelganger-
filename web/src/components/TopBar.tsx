import { DownloadIcon, LogoMark, MoonIcon, SunIcon } from "./Icons.js";
import { Indicator } from "./Transitions.js";
import type { HeadlineSummary, ShiftCheckpoint } from "../types.js";

export type AppSpace = "twin-lab" | "live" | "cases" | "report";

export interface RunListItem {
  runId: string;
  mode: "full" | "nightly";
  repoName: string;
  status: ShiftCheckpoint["status"];
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  crashRecoveryCount: number;
  isSampleFixture: boolean;
  eventCount: number;
  summary: HeadlineSummary;
}

interface TopBarProps {
  activeSpace: AppSpace;
  onSelectSpace: (space: AppSpace) => void;
  shiftMode: "morning" | "night";
  onSetShiftMode: (mode: "morning" | "night") => void;
  runs: RunListItem[];
  selectedRunId: string;
  onSelectRunId: (id: string) => void;
  onExportHtml: () => void;
  hasCheckpoint: boolean;
  openCasesCount: number;
}

const NAV_ITEMS: Array<{ id: AppSpace; label: string; mobileLabel: string }> = [
  { id: "twin-lab", label: "Twin Lab", mobileLabel: "Twin Lab" },
  { id: "live", label: "Live Shift", mobileLabel: "Live" },
  { id: "cases", label: "Case Files", mobileLabel: "Cases" },
  { id: "report", label: "Morning Report", mobileLabel: "Report" },
];

export function TopBar({
  activeSpace,
  onSelectSpace,
  shiftMode,
  onSetShiftMode,
  runs,
  selectedRunId,
  onSelectRunId,
  onExportHtml,
  hasCheckpoint,
  openCasesCount,
}: TopBarProps) {
  const awaitingRun = selectedRunId && !runs.some((r) => r.runId === selectedRunId);
  const formatRunOptionLabel = (r: RunListItem): string => {
    if (r.isSampleFixture) return `${r.repoName} (sample)`;
    if (r.runId === "verified-nightshift-6h") return `${r.repoName} (6h)`;
    if (r.runId === "verified-tirion-v2") return `${r.repoName} (tirion)`;
    if (r.runId === "verified-corekit-v2") return `${r.repoName} (gemini)`;
    return `${r.repoName} (${r.runId.slice(0, 10)})`;
  };

  return (
    <header className="dg-bar">
      <div className="dg-bar-in justify-between">
        <div className="flex items-center gap-5 min-w-0">
          <button
            type="button"
            onClick={() => onSelectSpace("twin-lab")}
            className="inline-flex items-center gap-2.5 shrink-0 cursor-pointer"
            aria-label="Doppelgänger Twin Lab"
          >
            <LogoMark />
            <span className="text-[17px] font-extrabold tracking-tight">Doppelgänger</span>
          </button>

          {/* Desktop 4-space navigation (>= 1024px so zero overlap on tablet/desktop) */}
          <nav aria-label="Primary" className="hidden lg:flex items-center gap-1 shrink-0">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="dg-tab"
                aria-current={activeSpace === item.id ? "page" : undefined}
                onClick={() => onSelectSpace(item.id)}
              >
                <span>{item.label}</span>
                {activeSpace === item.id && <Indicator id="desktop-nav" />}
                {item.id === "cases" && openCasesCount > 0 && (
                  <span
                    className="ml-1.5 px-1.5 py-0.5 rounded-full font-mono-tabular text-[11px] leading-none"
                    style={{
                      backgroundColor: "var(--red-bg)",
                      color: "var(--red-ink)",
                    }}
                  >
                    {openCasesCount}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {runs.length > 1 && (
            <label className="hidden xl:inline-flex items-center">
              <span className="sr-only">Select investigation run</span>
              <select
                value={selectedRunId}
                onChange={(e) => onSelectRunId(e.target.value)}
                className="dg-select font-mono-tabular"
              >
                {awaitingRun && <option value={selectedRunId}>Starting…</option>}
                {runs.map((r) => (
                  <option key={r.runId} value={r.runId}>
                    {formatRunOptionLabel(r)}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="dg-theme" role="group" aria-label="Shift theme">
            <button
              type="button"
              aria-pressed={shiftMode === "morning"}
              aria-label="07:00 light theme"
              onClick={() => onSetShiftMode("morning")}
            >
              <SunIcon />
              <span className="hidden sm:inline">07:00</span>
            </button>
            <button
              type="button"
              aria-pressed={shiftMode === "night"}
              aria-label="03:00 dark theme"
              onClick={() => onSetShiftMode("night")}
            >
              <MoonIcon />
              <span className="hidden sm:inline">03:00</span>
            </button>
          </div>

          <button
            type="button"
            disabled={!hasCheckpoint}
            onClick={onExportHtml}
            className="dg-btn dg-btn-ghost dg-btn-sm"
            aria-label="Export standalone HTML Morning Report"
          >
            <DownloadIcon />
            <span className="hidden md:inline">Export HTML</span>
          </button>
        </div>
      </div>

      {/* Mobile & tablet investigation run selector (< 1280px, zero clipping) */}
      {runs.length > 1 && (
        <div
          className="xl:hidden border-t px-4 py-1.5 flex items-center justify-between gap-3"
          style={{ borderColor: "var(--line-soft)", backgroundColor: "var(--panel)" }}
        >
          <span
            className="font-mono-tabular text-[11px] font-semibold shrink-0"
            style={{ color: "var(--mute)" }}
          >
            Investigation run
          </span>
          <label className="min-w-0 flex-1 max-w-[230px]">
            <span className="sr-only">Select investigation run</span>
            <select
              value={selectedRunId}
              onChange={(e) => onSelectRunId(e.target.value)}
              className="dg-select font-mono-tabular w-full"
            >
              {awaitingRun && <option value={selectedRunId}>Starting…</option>}
              {runs.map((r) => (
                <option key={r.runId} value={r.runId}>
                  {formatRunOptionLabel(r)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Dedicated full-width 4-tab mobile/tablet navigation row (< 1024px, zero overlap) */}
      <nav
        aria-label="Primary mobile"
        className="grid grid-cols-4 lg:hidden border-t px-2"
        style={{ borderColor: "var(--line-soft)" }}
      >
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="dg-tab justify-center px-1 text-[13px]"
            aria-current={activeSpace === item.id ? "page" : undefined}
            onClick={() => onSelectSpace(item.id)}
          >
            {item.mobileLabel}
            {activeSpace === item.id && <Indicator id="mobile-nav" />}
          </button>
        ))}
      </nav>
    </header>
  );
}
