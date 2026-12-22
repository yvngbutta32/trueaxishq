import { TRUEAXIS_LOGO_URL } from "@shared/const";
import { DEFAULT_PUBLIC_BOOKING_SCHEDULE, getPublishedBookingServiceCatalog, PUBLIC_BOOKING_TIME_SLOTS, type PublicBookingService } from "@shared/publicBookingRules";
/* TrueAxis HQ — Full Dashboard (DB-backed)
 * All panels connected to real tRPC/database procedures
 * Design: "Mechanical Ledger" — hairline drafting-table form, ledger mono captions,
 * brand families: navy #1B2D4F / amber #D4922A / pine #1E6B45 / brick #C0392B
 */

import { useState, useEffect, useRef, useLayoutEffect, useCallback, memo, useMemo, useId, lazy, Suspense } from "react";
import { useFormFields } from "@/hooks/useFormFields";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { OnboardingChecklist } from "@/components/OnboardingChecklist";
import { ActionCards } from "@/components/ActionCards";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { FeatureLock } from "@/components/FeatureLock";
import { useAuth } from "@/_core/hooks/useAuth";
import AIAssistant from "@/components/AIAssistant";
import { HealthMonitor } from "@/components/HealthMonitor";
import { PanelErrorBoundary } from "@/components/PanelErrorBoundary";
import GlobalSearch from "@/components/GlobalSearch";
import { PanelTabs } from "@/components/PanelTabs";
import {
  LayoutDashboard, Users, Calendar, FileText, Mail,
  BarChart3, Settings, Zap, Plus, TrendingUp,
  DollarSign, Clock, CheckCircle, ArrowUpRight,
  ChevronRight, LogOut, X, Edit2, Trash2, Send,
  Download, Phone, AlertCircle, RefreshCw, User,
  Building, Save, Bot, CreditCard,
  ExternalLink, Bell, Search, ChevronDown, Loader2, Link,
  Globe, ToggleLeft, ToggleRight, Printer, Eye, EyeOff,
  Copy, Check, Star, Activity, HeartPulse, MoreHorizontal, Camera, FileSignature, Sparkles, Upload,
  Home, Crown, ArrowRight, Shield, Inbox, MessageSquare, Tag, ThumbsUp, CalendarX, Link2, Wifi, WifiOff,
  Package, Receipt, Smartphone, Rocket, UsersRound, MapPin, PlugZap, Webhook
} from "lucide-react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, BarChart, Bar,
  PieChart, Pie, Cell
} from "recharts";

import { type ActivePanel, type ConfirmState, type LineItem, Field, FREQUENCY_LABELS, FREQUENCY_COLORS, defaultConfirm, LEGACY_PANEL_REDIRECTS, getGreeting, formatCurrency, formatDate, formatBookingDate, formatBookingTime, Skeleton, Modal, useFormField, LineItemRow } from "./shared";

// ─── Scheduling Panel ─────────────────────────────────────────────────────────
function SchedulingPanel() {
  const utils = trpc.useUtils();
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ clientName: "", clientEmail: "", service: "", date: "", time: "", duration: 60, notes: "" });
  const setSchedFormField = useFormFields(setForm);
  const setSchedClientName  = setSchedFormField("clientName");
  const setSchedClientEmail = setSchedFormField("clientEmail");
  const setSchedService     = setSchedFormField("service");
  const setSchedDate        = setSchedFormField("date");
  const setSchedTime        = setSchedFormField("time");
  const setSchedNotes       = setSchedFormField("notes");
  const [schedConfirm, setSchedConfirm] = useState<ConfirmState>(defaultConfirm);
  const [smartSuggestions, setSmartSuggestions] = useState<{ date: string; time: string; reason: string }[]>([]);
  const [statusFilter, setStatusFilter] = useState<"all" | "scheduled" | "completed" | "cancelled" | "no_show">("all");
  const [formError, setFormError] = useState("");

  const smartSchedule = trpc.ai.smartSchedule.useMutation({
    onSuccess: (data) => {
      setSmartSuggestions(data.suggestions);
      if (data.suggestions.length > 0) toast.success(`AI found ${data.suggestions.length} optimal time slot${data.suggestions.length === 1 ? "" : "s"}!`);
      else toast.info("No suggestions available. Please enter a date manually.");
    },
    onError: () => toast.error("AI scheduling unavailable. Please set a date manually."),
  });

  const { data: bookingList, isLoading } = trpc.bookings.list.useQuery({ status: "all" });
  const { data: clientList } = trpc.clients.list.useQuery({ search: "", status: "all" });
  const { data: capacityForecast, isLoading: forecastLoading } = trpc.dispatch.capacityForecast.useQuery({ days: 14 });

  const createBooking = trpc.bookings.create.useMutation({
    onSuccess: () => { utils.bookings.list.invalidate(); toast.success("Booking confirmed!"); setShowAdd(false); setForm({ clientName: "", clientEmail: "", service: "", date: "", time: "", duration: 60, notes: "" }); setFormError(""); setSmartSuggestions([]); },
    onError: (e) => toast.error(e.message),
  });
  const updateStatus = trpc.bookings.updateStatus.useMutation({
    onSuccess: () => { utils.bookings.list.invalidate(); toast.success("Status updated."); },
    onError: (e) => toast.error(e.message),
  });
  const deleteBooking = trpc.bookings.delete.useMutation({
    onSuccess: () => { utils.bookings.list.invalidate(); toast.success("Booking removed."); },
    onError: (e) => toast.error(e.message),
  });

  const statusColor: Record<string, string> = {
    scheduled: "bg-green-500/10 text-green-600",
    completed: "bg-[#1B2D4F]/[0.06] text-[var(--brand-navy-ink)]",
    cancelled: "bg-red-500/10 text-red-500",
    no_show: "bg-[var(--muted)] text-[var(--muted-foreground)]",
  };

  const filteredBookings = useMemo(() => (bookingList ?? []).filter(b => statusFilter === "all" || b.status === statusFilter), [bookingList, statusFilter]);
  const statusFilters: Array<{ value: typeof statusFilter; label: string }> = [
    { value: "all", label: "All" },
    { value: "scheduled", label: "Scheduled" },
    { value: "completed", label: "Completed" },
    { value: "cancelled", label: "Cancelled" },
    { value: "no_show", label: "No-show" },
  ];
  const statusFilterCount = (value: typeof statusFilter) => value === "all" ? (bookingList?.length ?? 0) : (bookingList?.filter(b => b.status === value).length ?? 0);
  const submitBooking = () => {
    if (!form.clientName.trim()) { setFormError("Enter a client name before confirming the booking."); return; }
    if (!form.date) { setFormError("Choose a booking date before confirming the booking."); return; }
    if (!form.time) { setFormError("Choose a booking time before confirming the booking."); return; }
    setFormError("");
    createBooking.mutate(form);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[var(--foreground)]">Scheduling</h2>
          <p className="text-sm text-[var(--muted-foreground)]">{bookingList?.filter(b => b.status === "scheduled").length || 0} upcoming sessions</p>
        </div>
        <Button variant="yellow" type="button" size="sm" className="gradient-amber text-[#221205] border-0 hover:opacity-90 gap-1.5" onClick={() => { setFormError(""); setShowAdd(true); }}>
          <Plus className="w-3.5 h-3.5" />New Booking
        </Button>
      </div>

      <FeatureLock feature="capacityForecast" label="Capacity forecasting">
      <div className="bg-white rounded-xl border border-[var(--border)] p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--foreground)]">14-day capacity forecast</h3>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">Private planning aid. Daily capacity is each member's weekly capacity averaged over five workdays; blocked minutes come from private availability blocks. No attendance, payroll, GPS, or client-facing claims.</p>
          </div>
          <span className="rounded-full bg-[var(--background)] px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-[var(--muted-foreground)]">Planning only</span>
        </div>
        {forecastLoading ? <Skeleton className="mt-4 h-24" /> : !capacityForecast || capacityForecast.days.length === 0 || capacityForecast.days.every(day => day.members.length === 0) ? (
          <p className="mt-4 rounded-lg bg-[var(--background)] px-4 py-3 text-xs text-[var(--muted-foreground)]">No active team members yet. Add team members to see a forward capacity forecast.</p>
        ) : (
          <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="14-day capacity forecast table">
            <table className="w-full min-w-[720px] text-xs">
              <thead>
                <tr className="text-left text-[var(--muted-foreground)]">
                  <th className="pb-2 pr-3 font-semibold">Member</th>
                  {capacityForecast.days.map(day => <th key={day.dateKey} className="pb-2 px-1 text-center font-medium">{new Date(day.dateKey + "T00:00:00Z").toLocaleDateString("en-US", { month: "numeric", day: "numeric", timeZone: "UTC" })}</th>)}
                </tr>
              </thead>
              <tbody>
                {capacityForecast.days[0].members.map(member => (
                  <tr key={member.teamMemberId} className="border-t border-[var(--muted)]">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ backgroundColor: member.color }} />
                      <span className="font-medium text-[var(--foreground)]">{member.name}</span>
                    </td>
                    {capacityForecast.days.map(day => {
                      const cell = day.members.find(entry => entry.teamMemberId === member.teamMemberId);
                      const utilization = cell?.utilization ?? 0;
                      const over = cell?.overCapacity ?? false;
                      const tone = over ? "bg-rose-100 text-rose-800" : utilization >= 0.8 ? "bg-amber-100 text-amber-800" : utilization > 0 ? "bg-emerald-100 text-emerald-800" : "bg-[var(--background)] text-[var(--muted-foreground)]";
                      return <td key={day.dateKey} className="py-2 px-1 text-center"><span className={`inline-block w-11 rounded-md px-1 py-0.5 font-semibold ${tone}`}>{Math.round(utilization * 100)}%</span></td>;
                    })}
                  </tr>
                ))}
                <tr className="border-t border-[var(--muted)]">
                  <td className="py-2 pr-3 font-medium text-[var(--muted-foreground)]">Unassigned visits</td>
                  {capacityForecast.days.map(day => <td key={day.dateKey} className="py-2 px-1 text-center"><span className={`inline-block w-11 rounded-md px-1 py-0.5 font-semibold ${day.unassignedVisitCount > 0 ? "bg-indigo-100 text-indigo-800" : "bg-[var(--background)] text-[var(--muted-foreground)]"}`}>{day.unassignedVisitCount || "–"}</span></td>)}
                </tr>
              </tbody>
            </table>
            <p className="mt-3 text-[11px] text-[var(--muted-foreground)]">Over 100% (rose) means the member is scheduled beyond the daily baseline — review or accept the intentional overload. Blocked private time is not counted as scheduled load.</p>
          </div>
        )}
      </div>
      </FeatureLock>

      {bookingList && bookingList.length > 0 && <div role="group" aria-label="Filter bookings by status" className="flex flex-wrap gap-1.5">
        {statusFilters.map(filter => <button key={filter.value} type="button" aria-pressed={statusFilter === filter.value} onClick={() => setStatusFilter(filter.value)} className={`min-h-9 rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]/50 ${statusFilter === filter.value ? "border-[#D4922A] bg-[#D4922A] text-[#221205]" : "border-[var(--border)] bg-white text-[var(--muted-foreground)] hover:bg-[var(--background)]"}`}>{filter.label} <span className="opacity-75">{statusFilterCount(filter.value)}</span></button>)}
      </div>}

      <div className="bg-white rounded-xl border border-[var(--border)] overflow-hidden">
        <div className="hidden sm:grid grid-cols-5 gap-4 px-5 py-3 bg-[var(--background)] text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wide">
          <span className="col-span-2">Client / Service</span>
          <span>Date & Time</span>
          <span>Duration</span>
          <span>Status</span>
        </div>
        {isLoading ? (
          <div className="space-y-px">{[...Array(3)].map((_, i) => <div key={i} className="px-5 py-4 border-t border-[var(--muted)]"><Skeleton className="h-10" /></div>)}</div>
        ) : !bookingList || bookingList.length === 0 ? (
          <div className="text-center py-16 text-[var(--muted-foreground)]">
            <Calendar className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="text-sm font-medium text-[var(--muted-foreground)]">No bookings yet</p>
            <p className="text-xs mt-1">Create your first booking or share your booking page with clients.</p>
            <Button variant="yellow" type="button" size="sm" className="mt-4 gradient-amber text-[#221205] border-0 hover:opacity-90 gap-1.5" onClick={() => { setFormError(""); setShowAdd(true); }}><Plus className="w-3.5 h-3.5" />New Booking</Button>
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="text-center py-12 text-[var(--muted-foreground)]">
            <p className="text-sm font-medium text-[var(--muted-foreground)]">No bookings match this status</p>
            <p className="text-xs mt-1">Choose another status or show every booking.</p>
            <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => setStatusFilter("all")}>Show all bookings</Button>
          </div>
        ) : filteredBookings.map(b => (
          <div key={b.id} className="flex flex-col sm:grid sm:grid-cols-5 gap-2 sm:gap-4 px-4 sm:px-5 py-3 sm:py-4 border-t border-[var(--muted)] hover:bg-[var(--background)] transition-colors">
            <div className="sm:col-span-2">
              <p className="text-sm font-semibold text-[var(--foreground)]">{b.clientName}</p>
              <p className="text-xs text-[var(--muted-foreground)]">{b.service || "General Session"}</p>
              {b.depositStatus ? (
                <span className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${b.depositStatus === "paid" ? "bg-green-500/10 text-green-600" : "bg-amber-100 text-amber-700"}`}>
                  {b.depositStatus === "paid" ? "Deposit paid" : "Deposit due"}
                  {b.depositAmountCents ? ` $${(b.depositAmountCents / 100).toFixed(b.depositAmountCents % 100 === 0 ? 0 : 2)}` : ""}
                </span>
              ) : null}
              {/* Mobile-only: show date/time inline */}
              <div className="flex items-center gap-2 mt-0.5 sm:hidden">
                <span className="text-xs text-[var(--muted-foreground)]">{formatBookingDate(b.date)} · {formatBookingTime(b.time)}</span>
                <span className="text-xs text-[var(--muted-foreground)]">{b.duration}m</span>
              </div>
            </div>
            <div className="hidden sm:block">
              <p className="text-sm font-medium text-[var(--foreground)]">{formatBookingDate(b.date)}</p>
              <p className="text-xs text-[var(--muted-foreground)]">{formatBookingTime(b.time)}</p>
            </div>
            <p className="hidden sm:block text-sm text-[var(--muted-foreground)]">{b.duration} min</p>
            <div className="flex items-center justify-between">
              <select
                value={b.status}
                onChange={e => updateStatus.mutate({ id: b.id, status: e.target.value as "scheduled" | "completed" | "cancelled" | "no_show" })}
                className={`text-xs px-2 py-1 rounded-full font-medium border-0 cursor-pointer ${statusColor[b.status] || "bg-[var(--muted)] text-[var(--muted-foreground)]"}`}
                aria-label={`Update booking status for ${b.clientName}`}
              >
                <option value="scheduled">Scheduled</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
                <option value="no_show">No Show</option>
              </select>
              <button type="button" onClick={() => setSchedConfirm({ open: true, title: "Remove Booking?", description: "Remove this booking? This cannot be undone.", onConfirm: () => deleteBooking.mutate({ id: b.id }) })} className="ml-2 rounded-lg p-2 text-[var(--foreground-soft)] transition-colors hover:bg-red-500/100/10 hover:text-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400" aria-label={`Delete booking for ${b.clientName}`}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="New Booking">
        <div className="space-y-4">
          <div>
            <label htmlFor="sched-existing-client" className="block text-xs font-semibold text-[var(--muted-foreground)] mb-1.5">Select Existing Client</label>
            <select
              id="sched-existing-client"
              onChange={e => {
                const parsed = parseInt(e.target.value, 10); const c = !isNaN(parsed) ? clientList?.find(c => c.id === parsed) : undefined;
                if (c) setForm(p => ({ ...p, clientName: c.name, clientEmail: c.email || "", service: c.service || "" }));
              }}
              className="form-input-light"
            >
              <option value="">— Or enter manually below —</option>
              {clientList?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <Field label="Client Name" value={form.clientName} onChange={setSchedClientName} placeholder="Jane Smith" required autoComplete="name" enterKeyHint="next" />
          <Field label="Client Email" value={form.clientEmail} onChange={setSchedClientEmail} placeholder="jane@example.com" type="email" autoComplete="email" enterKeyHint="next" />
          <Field label="Service" value={form.service} onChange={setSchedService} placeholder="Strategy Session, Coaching Call..." autoComplete="off" enterKeyHint="next" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date *" value={form.date} onChange={setSchedDate} placeholder="2026-03-20" type="date" required />
            <Field label="Time *" value={form.time} onChange={setSchedTime} placeholder="14:00" type="time" required />
          </div>
          <div>
            <label htmlFor="sched-duration" className="block text-xs font-semibold text-[var(--muted-foreground)] mb-1.5">Duration (minutes)</label>
            <select id="sched-duration" value={form.duration} onChange={e => setForm(p => ({ ...p, duration: parseInt(e.target.value, 10) || 60 }))} className="form-input-light">
              {[15, 30, 45, 60, 90, 120].map(d => <option key={d} value={d}>{d} minutes</option>)}
            </select>
          </div>
          <Field label="Notes" value={form.notes} onChange={setSchedNotes} placeholder="Session goals, preparation notes..." textarea />

          {/* AI Smart Schedule */}
          <div className="bg-amber-500/10 rounded-xl p-3 border border-amber-500/20">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-amber-ink flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" />AI Time Suggestions</p>
              <Button type="button" size="sm" variant="outline" className="h-6 text-xs px-2 border-amber-500/30 text-amber-ink hover:bg-amber-100" onClick={() => smartSchedule.mutate({ clientName: form.clientName || "client", service: form.service, notes: form.notes })} disabled={smartSchedule.isPending} aria-busy={smartSchedule.isPending}>
                {smartSchedule.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : "Suggest Times"}
              </Button>
            </div>
            {smartSuggestions.filter(s => s && s.date && s.time).length > 0 ? (
              <div className="space-y-1.5">
                {smartSuggestions.filter(s => s && s.date && s.time).map((s, i) => (
                  <button key={i} onClick={() => { setForm(p => ({ ...p, date: s.date, time: s.time })); setSmartSuggestions([]); toast.success("Time slot applied!"); }} className="w-full text-left px-3 py-2 rounded-lg bg-white border border-amber-500/20 hover:border-amber-300 transition-colors">
                    <span className="text-xs font-semibold text-[var(--foreground)]">{s.date} at {s.time}</span>
                    <span className="text-xs text-[var(--muted-foreground)] ml-2">{s.reason}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-amber-ink">Click "Suggest Times" to get AI-recommended slots based on your schedule.</p>
            )}
          </div>

          {formError && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{formError}</p>}
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => { setShowAdd(false); setFormError(""); }}>Cancel</Button>
            <Button variant="yellow" type="button" className="flex-1 gradient-amber text-[#221205] border-0 hover:opacity-90" onClick={submitBooking} disabled={createBooking.isPending} aria-busy={createBooking.isPending}>
              {createBooking.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Confirm Booking"}
            </Button>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={schedConfirm.open}
        onOpenChange={(open) => !open && setSchedConfirm(defaultConfirm)}
        title={schedConfirm.title}
        description={schedConfirm.description}
        onConfirm={() => { schedConfirm.onConfirm(); setSchedConfirm(defaultConfirm); }}
        confirmLabel="Remove"
        variant="destructive"
      />
    </div>
  );
}

// ─── Frequency helpers (shared by InvoicesPanel) ────────────────────────────


export { SchedulingPanel };
