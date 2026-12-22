/* TrueAxis HQ — mobile navigation.
 * Nav groups and primary tabs come from navStructure.ts — the single source
 * of truth shared with the desktop sidebar. Strategy: 4 primary daily-use
 * tabs + 1 "More" tab that opens a full-screen sheet listing every panel,
 * grouped exactly like the desktop sidebar. 2 taps max to reach anything.
 */

import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  AlertCircle, Calendar, DollarSign, Globe, Star, Users,
} from "lucide-react";
import { type ActivePanel } from "./shared";
import { MOBILE_PRIMARY_TABS, MOBILE_SHEET_GROUPS } from "./navStructure";

// ─── Mobile Quick-Stats Strip ─────────────────────────────────────────────────
function MobileQuickStats() {
  const { data: stats } = trpc.analytics.overview.useQuery(undefined, { retry: 1 });
  const { data: overdueList = [] } = trpc.invoices.list.useQuery({ status: "overdue" }, { retry: 1 });
  const { data: scheduledBookings = [] } = trpc.bookings.list.useQuery({ status: "scheduled" }, { retry: 1 });

  const totalRevenue = stats?.totalRevenue ?? 0;
  const activeClients = stats?.activeClients ?? 0;
  const todayStr = new Date().toISOString().split("T")[0];
  const todayHuman = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const todaySessions = (scheduledBookings as any[]).filter(b => b.date === todayStr || b.date === todayHuman).length;
  const overdueCount = overdueList.length;

  return (
    <div
      className="md:hidden shrink-0 flex items-center"
      style={{
        background: "rgba(22,27,34,0.98)",
        backdropFilter: "blur(24px)",
        WebkitBackdropFilter: "blur(24px)",
        borderTop: "1px solid var(--border)",
        boxShadow: "0 -4px 20px rgba(0,0,0,0.25)",
      }}
    >
      {/* Revenue */}
      <div className="flex-1 flex flex-col items-center gap-0.5 py-2">
        <div className="flex items-center gap-1">
          <DollarSign className="w-3 h-3 text-[#E8A840]" />
          <span className="ledger-num text-xs font-extrabold text-white">{totalRevenue >= 1000 ? `$${(totalRevenue/1000).toFixed(1)}k` : `$${Math.round(totalRevenue)}`}</span>
        </div>
        <span className="text-[9px] text-white/55 font-medium uppercase tracking-wide">Revenue</span>
      </div>
      <div className="w-px h-7 bg-white/20" />
      {/* Active Clients */}
      <div className="flex-1 flex flex-col items-center gap-0.5 py-2">
        <div className="flex items-center gap-1">
          <Users className="w-3 h-3 text-[#8FA6C9]" />
          <span className="ledger-num text-xs font-extrabold text-white">{activeClients}</span>
        </div>
        <span className="text-[9px] text-white/55 font-medium uppercase tracking-wide">Clients</span>
      </div>
      <div className="w-px h-7 bg-white/20" />
      {/* Today's Sessions */}
      <div className="flex-1 flex flex-col items-center gap-0.5 py-2">
        <div className="flex items-center gap-1">
          <Calendar className="w-3 h-3 text-[#E8A840]" />
          <span className="text-xs font-extrabold text-white">{todaySessions}</span>
        </div>
        <span className="text-[9px] text-white/55 font-medium uppercase tracking-wide">Today</span>
      </div>
      <div className="w-px h-7 bg-white/20" />
      {/* Overdue */}
      <div className="flex-1 flex flex-col items-center gap-0.5 py-2">
        <div className="flex items-center gap-1">
          <AlertCircle className={`w-3 h-3 ${overdueCount > 0 ? "text-red-400" : "text-white/40"}`} />
          <span className={`text-xs font-extrabold ${overdueCount > 0 ? "text-red-400" : "text-white"}`}>{overdueCount}</span>
        </div>
        <span className="text-[9px] text-white/55 font-medium uppercase tracking-wide">Overdue</span>
      </div>
    </div>
  );
}

// ─── Mobile Bottom Nav ────────────────────────────────────────────────────────
function MobileBottomNav({ active, setActive }: { active: ActivePanel; setActive: (p: ActivePanel) => void }) {
  const [showSheet, setShowSheet] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const wasSheetOpenRef = useRef(false);
  const [, navigate] = useLocation();
  const { user } = useAuth();

  const isSheetPanelActive = !MOBILE_PRIMARY_TABS.some(t => t.panel === active);

  const handleSheetNav = (panel: ActivePanel) => {
    setActive(panel);
    setShowSheet(false);
  };

  useEffect(() => {
    // Return focus to the More button only when the sheet closes, never on first mount.
    if (!showSheet) {
      if (wasSheetOpenRef.current) moreButtonRef.current?.focus();
      wasSheetOpenRef.current = false;
      return;
    }
    wasSheetOpenRef.current = true;
    sheetRef.current?.querySelector<HTMLElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowSheet(false);
        return;
      }
      if (event.key !== "Tab") return;
      // Keep keyboard focus inside the open sheet while the rest of the page is covered.
      const focusable = Array.from(sheetRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? []);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showSheet]);

  return (
    // Outer wrapper: shrink-0 so the nav never gets squashed in the flex column.
    // NO fixed/transform on the nav itself — avoids iOS stacking-context bugs.
    // The sheet uses absolute positioning relative to this wrapper.
    <div className="shrink-0 relative md:hidden">
      {/* Full-feature sheet backdrop — covers only the viewport above the nav */}
      {showSheet && (
        <div
          className="fixed inset-0 z-40 bg-black/60"
          onClick={() => setShowSheet(false)}
          aria-hidden="true"
        />
      )}

      {/* Full-feature sheet — absolutely positioned above the nav bar, no transforms */}
      <div
        ref={sheetRef}
        id="mobile-all-features"
        className={`absolute left-0 right-0 z-50 bg-[#1B2D4F] rounded-t-3xl shadow-2xl overflow-y-auto ${
          showSheet ? "block" : "hidden"
        }`}
        style={{ bottom: "100%", maxHeight: "70vh" }}
        role="dialog"
        aria-label="All features"
        aria-hidden={!showSheet}
        aria-modal="true"
      >
        {/* Drag handle */}
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        <div className="px-4 pb-6 pt-1 space-y-5">
          <p className="text-xs font-bold text-white/80 uppercase tracking-widest px-1">All Features</p>

          {MOBILE_SHEET_GROUPS.map((section) => {
            const groupId = `mobile-sheet-group-${section.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
            return (
            <div key={section.label} role="group" aria-labelledby={groupId}>
              <p id={groupId} className="text-[10px] font-semibold text-[#E8A840] uppercase tracking-wider mb-2 px-1">{section.label}</p>
              <div className="grid grid-cols-4 gap-1.5">
                {section.items.map((item) => (
                  <button
                    type="button"
                    key={item.panel}
                    onClick={() => handleSheetNav(item.panel)}
                    aria-label={item.label}
                    aria-current={active === item.panel ? "page" : undefined}
                    className={`relative flex flex-col items-center justify-center py-3.5 px-1 rounded-xl gap-1.5 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] ${
                      active === item.panel
                        ? "bg-[#D4922A]/20 text-[#E8A840]"
                        : "bg-white/8 text-white/65 hover:bg-white/15 hover:text-white"
                    }`}
                  >
                    {item.badge && (
                      <span className="absolute top-1.5 right-1.5 text-[8px] font-bold bg-[#D4922A]/30 text-[#FFD9A0] px-1 py-0.5 rounded-full leading-none">
                        {item.badge}
                      </span>
                    )}
                    <item.icon className="w-5 h-5" aria-hidden="true" />
                    <span className="text-[10px] font-medium text-center leading-tight">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
            );
          })}

          {/* Quick links row — escape hatches that are not panels */}
          <div className="border-t border-white/10 pt-4 flex gap-2">
            {(user as { isOwner?: boolean } | null)?.isOwner && (
              <button
                type="button"
                onClick={() => { navigate("/admin"); setShowSheet(false); }}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/8 text-white/65 hover:bg-white/15 hover:text-white transition-all text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
              >
                <Star className="w-4 h-4" />
                Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => { navigate("/"); setShowSheet(false); }}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/8 text-white/65 hover:bg-white/15 hover:text-white transition-all text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
            >
              <Globe className="w-4 h-4" />
              Public Site
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Nav Bar — wrapper div already has display:block; nav fills it.
          relative z-50 keeps the bar clickable ABOVE the sheet backdrop (z-40):
          the backdrop is meant to dim only the content above the nav, so while the
          sheet is open the tab buttons and the All-features toggle must stay live. */}
      <nav
        className="w-full relative z-50"
        aria-label="Mobile navigation"
        style={{
          background: "rgba(27,45,79,0.98)",
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          borderTop: "1px solid var(--border)",
          boxShadow: "0 -2px 16px rgba(0,0,0,0.25)",
          paddingBottom: "max(env(safe-area-inset-bottom, 0px), 10px)",
          paddingLeft:  "max(env(safe-area-inset-left,   0px), 0px)",
          paddingRight: "max(env(safe-area-inset-right,  0px), 0px)",
        }}
      >
        <div className="flex items-stretch">
          {/* 4 primary tabs */}
          {MOBILE_PRIMARY_TABS.map((tab) => {
            const isActive = active === tab.panel && !showSheet;
            return (
              <button
                type="button"
                key={tab.panel}
                onClick={() => { setActive(tab.panel); setShowSheet(false); }}
                aria-label={tab.label}
                aria-current={isActive ? "page" : undefined}
                className="flex-1 flex flex-col items-center justify-center pt-2.5 pb-1 gap-1 min-h-[52px] transition-all active:scale-95 relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D4922A]"
                style={{ color: isActive ? "#D4922A" : "rgba(255,255,255,0.62)" }}
              >
                {isActive && (
                  <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-[#D4922A]" />
                )}
                <tab.icon className="w-[22px] h-[22px]" aria-hidden="true" />
                <span className="text-[11px] font-medium leading-none">{tab.label}</span>
              </button>
            );
          })}

          {/* All Features button — opens the full sheet */}
          <button
            type="button"
            ref={moreButtonRef}
            onClick={() => setShowSheet(v => !v)}
            aria-label="More — all features"
            aria-expanded={showSheet}
            aria-controls="mobile-all-features"
            className="flex-1 flex flex-col items-center justify-center pt-2.5 pb-1 gap-1 min-h-[52px] transition-all active:scale-95 relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D4922A]"
            style={{ color: isSheetPanelActive || showSheet ? "#D4922A" : "rgba(255,255,255,0.62)" }}
          >
            {(isSheetPanelActive || showSheet) && (
              <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-[#D4922A]" />
            )}
            {/* 3×3 grid icon to signal "all features" */}
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
              <rect x="2" y="2" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.9" />
              <rect x="10" y="2" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.9" />
              <rect x="2" y="10" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.9" />
              <rect x="10" y="10" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.9" />
              <rect x="18" y="2" width="2" height="2" rx="0.5" fill="currentColor" opacity="0.5" />
              <rect x="18" y="10" width="2" height="2" rx="0.5" fill="currentColor" opacity="0.5" />
              <rect x="2" y="18" width="2" height="2" rx="0.5" fill="currentColor" opacity="0.5" />
              <rect x="10" y="18" width="2" height="2" rx="0.5" fill="currentColor" opacity="0.5" />
            </svg>
            <span className="text-[11px] font-medium leading-none">More</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export { MobileQuickStats, MobileBottomNav };
