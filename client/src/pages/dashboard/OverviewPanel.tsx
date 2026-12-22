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
import { SystemHealthCard } from "@/components/SystemHealthCard";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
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

import OnboardingFirstHour from "./OnboardingFirstHour";
import { FirstRunDemoPrompt } from "@/components/FirstRunDemoPrompt";
import { ChangelogModal } from "./ChangelogModal";
import { type ActivePanel, type ConfirmState, type LineItem, Field, FREQUENCY_LABELS, FREQUENCY_COLORS, defaultConfirm, LEGACY_PANEL_REDIRECTS, getGreeting, formatCurrency, formatDate, formatBookingDate, formatBookingTime, Skeleton, PanelEmptyState, Modal, useFormField, LineItemRow } from "./shared";

// ─── Overview Panel ───────────────────────────────────────────────────────────
function OverviewPanel({ userName, setActivePanel }: { userName: string; setActivePanel: (p: ActivePanel) => void }) {
  const { user } = useAuth();
  const { data: analytics, isLoading } = trpc.analytics.overview.useQuery(undefined, { retry: 2 });
  const { data: recentClients } = trpc.clients.list.useQuery({ search: "", status: "all" });
  const { data: recentBookings } = trpc.bookings.list.useQuery({ status: "scheduled" });
  const { data: overdueInvoices } = trpc.invoices.list.useQuery({ status: "overdue" }, { retry: 1 });
  const { data: pulseData } = trpc.pulse.getAll.useQuery(undefined, { retry: 1 });
  const { data: pnlData } = trpc.expenses.pnl.useQuery({}, { retry: 1 });
  const todayStr = new Date().toISOString().split("T")[0];
  const todayHuman = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  // Handle both ISO format ("2026-07-24") from manual bookings and human-readable ("Jul 24, 2026") from public bookings
  const todayBookings = (recentBookings || []).filter(b => b.date === todayStr || b.date === todayHuman);

  if (isLoading) return (
    <div className="space-y-5">
      <Skeleton className="h-8 w-48" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-28" />)}
      </div>
      <div className="grid lg:grid-cols-2 gap-6 stagger-children">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );

  const stats = [
    { label: "Total Revenue", value: formatCurrency(analytics?.totalRevenue || 0), change: "Collected payments, all time", icon: DollarSign, color: "#7A5210", ink: "var(--brand-amber-ink)" },
    { label: "Active Clients", value: String(analytics?.activeClients || 0), change: `${analytics?.totalClients || 0} total`, icon: Users, color: "#1B2D4F", ink: "var(--brand-navy-ink)" },
    { label: "Sessions Completed", value: String(analytics?.completedSessions || 0), change: `${analytics?.upcomingSessions || 0} upcoming`, icon: CheckCircle, color: "#1E6B45", ink: "var(--brand-pine-ink)" },
    { label: "Outstanding", value: formatCurrency(analytics?.outstanding || 0), change: "Awaiting payment", icon: Clock, color: "#C0392B", ink: "var(--brand-brick-ink)" },
  ];

  const monthlyData = analytics?.monthlyRevenue || [];
  const clientGrowthData = analytics?.clientGrowth || [];

  return (
    <div className="space-y-6">
      <FirstRunDemoPrompt />
      <OnboardingFirstHour setActivePanel={setActivePanel} />
      <ChangelogModal />
      <div className="flex items-stretch gap-3.5">
        <span className="hidden w-1 flex-shrink-0 self-stretch rounded-full bg-[#D4922A] sm:block" aria-hidden="true" />
        <div>
          <p className="ledger-label text-amber-ink">
            {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
          </p>
          <h1 className="display-type mt-1 text-2xl font-extrabold text-[var(--foreground)]">
            {getGreeting()}, {userName || "there"} 👋
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Here's what's happening with your business today.
          </p>
        </div>
      </div>

      {/* Today's ledger — three quick answers before the deeper detail */}
      <div className="grid grid-cols-1 overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-xs sm:grid-cols-3">
        {[
          {
            panel: "scheduling" as ActivePanel,
            label: "Today's sessions",
            value: `${todayBookings.length}`,
            detail: todayBookings.length === 0 ? "Nothing booked for today" : todayBookings.length === 1 ? "One session on the calendar" : `${todayBookings.length} sessions on the calendar`,
            tone: todayBookings.length > 0 ? "text-amber-ink" : "text-[var(--foreground)]",
          },
          {
            panel: "billing" as ActivePanel,
            label: "Overdue invoices",
            value: `${overdueInvoices?.length ?? 0}`,
            detail: (overdueInvoices?.length ?? 0) === 0 ? "Nothing past due" : "Follow up when you can",
            tone: (overdueInvoices?.length ?? 0) > 0 ? "text-[var(--brand-brick-ink)]" : "text-[var(--foreground)]",
          },
          {
            panel: "billing" as ActivePanel,
            label: "Outstanding",
            value: formatCurrency(analytics?.outstanding || 0),
            detail: (analytics?.outstanding || 0) > 0 ? "Awaiting payment" : "All clear for now",
            tone: "text-[var(--brand-navy-ink)]",
          },
        ].map((cell, index) => (
          <button
            key={cell.label}
            type="button"
            onClick={() => setActivePanel(cell.panel)}
            className={`group flex items-baseline gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--background)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D4922A] ${index > 0 ? "border-t border-[var(--border)] sm:border-l sm:border-t-0" : ""}`}
          >
            <span className={`ledger-num min-w-[2ch] text-xl font-extrabold ${cell.tone}`}>{cell.value}</span>
            <span className="min-w-0">
              <span className="ledger-label block text-[10px]">{cell.label}</span>
              <span className="mt-0.5 block truncate text-[11px] text-[var(--muted-foreground)]">{cell.detail}</span>
            </span>
          </button>
        ))}
      </div>
      <OnboardingChecklist onNavigate={(panel) => setActivePanel(panel as ActivePanel)} />
      <ActionCards onNavigate={(panel) => setActivePanel(panel as ActivePanel)} />
      <SystemHealthCard enabled={user?.isOwner === true} />

      {/* ⚠️ Overdue Invoice Alert Banner */}
      {overdueInvoices && overdueInvoices.length > 0 && (
        <button
          type="button"
          onClick={() => setActivePanel("billing")}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-red-500/30 bg-red-500/8 hover:bg-red-500/12 transition-all text-left group alert-pulse"
        >
          <div className="w-8 h-8 rounded-lg bg-red-500/15 flex items-center justify-center flex-shrink-0">
            <AlertCircle className="w-4 h-4 text-red-600" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-red-600">
              {overdueInvoices.length} overdue invoice{overdueInvoices.length > 1 ? 's' : ''} — {formatCurrency(overdueInvoices.reduce((s, i) => s + (typeof i.balanceCents === "number" ? i.balanceCents / 100 : parseFloat(String(i.amount))), 0))} outstanding
            </p>
            <p className="text-xs text-[var(--foreground-soft)] mt-0.5">
              {overdueInvoices.slice(0, 2).map(i => i.clientName).join(", ")}{overdueInvoices.length > 2 ? ` +${overdueInvoices.length - 2} more` : ""}
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-red-600 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
        </button>
      )}

      {/* 📅 Today's Sessions Banner */}
      {todayBookings.length > 0 && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-[#D4922A]/25 bg-[#D4922A]/6">
          <div className="w-8 h-8 rounded-lg bg-[#D4922A]/15 flex items-center justify-center flex-shrink-0">
            <Calendar className="w-4 h-4 text-amber-ink" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-amber-ink">
              {todayBookings.length} session{todayBookings.length > 1 ? 's' : ''} today
            </p>
            <p className="text-xs text-[var(--foreground-soft)] mt-0.5 truncate">
              {todayBookings.map(b => `${b.clientName} at ${formatBookingTime(b.time)}`).join(" · ")}
            </p>
          </div>
          <button type="button" onClick={() => setActivePanel("scheduling")} aria-label="View today's schedule" className="text-xs text-amber-ink font-semibold hover:underline flex-shrink-0">View schedule</button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 stagger-children">
        {stats.map(s => (
          <div key={s.label} className="bg-white rounded-xl p-4 sm:p-5 border border-[var(--border)] card-lift group transition-all duration-200 hover:border-[var(--border-strong)]" style={{ '--card-glow': s.color } as React.CSSProperties}>
            <div className="flex items-start justify-between mb-2 sm:mb-3">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-white stat-icon-pop" style={{ backgroundColor: s.color }}>
                <s.icon className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              </div>
              <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--foreground-soft)]" aria-hidden="true" />
            </div>
            <p className="ledger-num text-xl sm:text-2xl font-extrabold text-[var(--foreground)] leading-tight">{s.value}</p>
            <p className="ledger-label text-[11px] sm:text-xs text-[var(--muted-foreground)] mt-0.5 leading-snug">{s.label}</p>
            <p className="text-[11px] sm:text-xs font-medium mt-1" style={{ color: s.ink }}>{s.change}</p>
          </div>
        ))}
      </div>

      {/* P&L Summary Card */}
      {pnlData && (
        <button
          type="button"
          onClick={() => setActivePanel("insights")}
          className="w-full flex items-center gap-4 px-4 py-3.5 rounded-xl border border-[var(--border)] bg-white hover:border-[#D4922A]/40 hover:bg-[#D4922A]/5 transition-all text-left group card-lift"
          style={{ '--card-glow': pnlData.netProfit >= 0 ? '#1E6B45' : '#C0392B' } as React.CSSProperties}
        >
          <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: pnlData.netProfit >= 0 ? 'rgba(30,107,69,0.15)' : 'rgba(255,107,107,0.15)' }}>
            <TrendingUp className="w-4 h-4" style={{ color: pnlData.netProfit >= 0 ? 'var(--brand-pine-ink)' : 'var(--brand-brick-ink)' }} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="ledger-num text-base font-extrabold" style={{ color: pnlData.netProfit >= 0 ? 'var(--brand-pine-ink)' : 'var(--brand-brick-ink)' }}>
                {pnlData.netProfit >= 0 ? '+' : ''}{formatCurrency(pnlData.netProfit)} net profit
              </span>
              <span className="text-xs text-[var(--foreground-soft)]">this period</span>
            </div>
            <div className="flex items-center gap-3 mt-0.5 flex-wrap">
              <span className="text-xs text-[var(--muted-foreground)]">Revenue: <span className="text-amber-ink font-semibold">{formatCurrency(pnlData.totalRevenue)}</span></span>
              <span className="text-xs text-[var(--muted-foreground)]">·</span>
              <span className="text-xs text-[var(--muted-foreground)]">Expenses: <span className="text-red-600 font-semibold">{formatCurrency(pnlData.totalExpenses)}</span></span>
              <span className="text-xs text-[var(--muted-foreground)]">·</span>
              <span className="text-xs text-[var(--muted-foreground)]">Margin: <span className="font-semibold" style={{ color: pnlData.netProfit >= 0 ? 'var(--brand-pine-ink)' : 'var(--brand-brick-ink)' }}>{pnlData.profitMargin}%</span></span>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[var(--muted-foreground)] group-hover:text-amber-ink transition-colors flex-shrink-0" />
        </button>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-4 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {([
          { icon: Plus,         label: "Add Client",     panel: "clients",    shortcut: "C" },
          { icon: Calendar,     label: "New Booking",    panel: "scheduling", shortcut: "B" },
          { icon: FileText,     label: "New Invoice",    panel: "billing",    shortcut: "N" },
          { icon: Mail,         label: "Outreach",       panel: "outreach",   shortcut: "O" },
          { icon: FileSignature,label: "New Proposal",   panel: "deals",      shortcut: "D" },
          { icon: Shield,       label: "New Contract",   panel: "deals",      shortcut: null },
          { icon: Receipt,      label: "Log Expense",    panel: "insights",   shortcut: null },
          { icon: Clock,        label: "Start Timer",    panel: "billing",    shortcut: null },
        ] as { icon: React.ElementType; label: string; panel: ActivePanel; shortcut: string | null }[]).map(({ icon: Icon, label, panel, shortcut }) => (
          <button
            key={label}
            type="button"
            onClick={() => setActivePanel(panel)}
            aria-keyshortcuts={shortcut ?? undefined}
            className="bg-white rounded-xl p-2.5 sm:p-3 border border-[var(--border)] card-lift flex flex-col items-center gap-1.5 text-center transition-all group relative"
          >
            {shortcut && (
              <kbd className="absolute top-1.5 right-1.5 px-1 py-0.5 rounded border border-white/12 text-[8px] text-[var(--foreground-soft)] font-mono leading-none hidden sm:block">{shortcut}</kbd>
            )}
            <div className="w-8 h-8 rounded-xl flex items-center justify-center stat-icon-pop border border-[color-mix(in_oklab,var(--foreground)_9%,transparent)]" style={{ backgroundColor: "color-mix(in oklab, var(--foreground) 4%, transparent)" }}>
              <Icon className="w-3.5 h-3.5 text-[var(--brand-navy-ink)]" aria-hidden="true" />
            </div>
            <span className="text-[10px] sm:text-[11px] font-semibold text-[var(--foreground)] leading-tight">{label}</span>
          </button>
        ))}
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-6 stagger-children">
        <div className="bg-white rounded-xl p-5 border border-[var(--border)]">
          <h3 className="font-bold text-[var(--foreground)] text-sm mb-4">Revenue (Last 6 Months)</h3>
          {monthlyData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={monthlyData}>
                <defs>
                  <linearGradient id="amberGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D4922A" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#D4922A" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.08)" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#9CA3AF" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#9CA3AF" }} axisLine={false} tickLine={false} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} />
                <Tooltip contentStyle={{ background: "var(--card)", color: "var(--foreground)", borderRadius: "12px", border: "1px solid var(--border)", boxShadow: "0 4px 20px rgba(0,0,0,0.1)", fontSize: "12px" }} formatter={(v: number) => [formatCurrency(v), "Revenue"]} />
                <Area type="monotone" dataKey="revenue" stroke="#D4922A" strokeWidth={2.5} fill="url(#amberGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <PanelEmptyState icon={<Activity className="w-8 h-8" />} title="No paid invoices yet" description="Revenue data will appear once you create and mark an invoice paid." action={<Button type="button" size="sm" variant="outline" onClick={() => setActivePanel("billing")}>New invoice</Button>} />
          )}
        </div>

        <div className="bg-white rounded-xl p-5 border border-[var(--border)]">
          <h3 className="font-bold text-[var(--foreground)] text-sm mb-4">Client Growth</h3>
          {clientGrowthData.some(d => d.count > 0) ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={clientGrowthData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.08)" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#9CA3AF" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#9CA3AF" }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ background: "var(--card)", color: "var(--foreground)", borderRadius: "12px", border: "1px solid var(--border)", boxShadow: "0 4px 20px rgba(0,0,0,0.1)", fontSize: "12px" }} />
                <Bar dataKey="count" fill="#D4922A" radius={[6, 6, 0, 0]} name="New Clients" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <PanelEmptyState icon={<Users className="w-8 h-8" />} title="No clients yet" description="Add your first client to see growth trends." action={<Button type="button" size="sm" variant="outline" onClick={() => setActivePanel("clients")}>Add a client</Button>} />
          )}
        </div>
      </div>

      {/* Client Pulse Summary Widget */}
      {pulseData && pulseData.length > 0 && (() => {
        const withPulse = pulseData.filter(d => d.pulse !== null);
        const churnRisk = withPulse.filter(d => d.pulse?.churnRisk === true).length;
        const upsellReady = withPulse.filter(d => d.pulse?.upsellReady === true).length;
        const goingSilent = withPulse.filter(d => d.pulse?.goingSilent === true).length;
        const avgScore = withPulse.length > 0
          ? Math.round(withPulse.reduce((s, d) => s + (d.pulse?.healthScore ?? 0), 0) / withPulse.length)
          : null;
        if (withPulse.length === 0) return null;
        return (
          <div className="bg-white rounded-xl border border-[var(--border)] p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <HeartPulse className="w-4 h-4 text-amber-ink" />
                <h3 className="font-bold text-sm text-[var(--foreground)]">Client Pulse</h3>
                <span className="text-xs bg-[#D4922A]/10 text-amber-ink font-semibold px-2 py-0.5 rounded-full">AI</span>
              </div>
              <button type="button" onClick={() => setActivePanel("pulse")} className="text-xs text-amber-ink hover:underline font-medium flex items-center gap-1">
                View pulse <ChevronRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="text-center p-3 bg-[var(--background)] rounded-xl">
                <p className="text-2xl font-extrabold" style={{ color: avgScore !== null ? (avgScore >= 75 ? "#1E6B45" : avgScore >= 50 ? "#7A5210" : "#C0392B") : "#9CA3AF" }}>{avgScore ?? "—"}</p>
                <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Avg Health</p>
              </div>
              <div className="text-center p-3 bg-red-500/10 rounded-xl">
                <p className="text-2xl font-extrabold text-[var(--brand-brick-ink)]">{churnRisk}</p>
                <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Churn Risk</p>
              </div>
              <div className="text-center p-3 bg-yellow-50 rounded-xl">
                <p className="text-2xl font-extrabold text-amber-ink">{goingSilent}</p>
                <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Going Silent</p>
              </div>
              <div className="text-center p-3 bg-[#D4922A]/10 rounded-xl">
                <p className="text-2xl font-extrabold text-amber-ink">{upsellReady}</p>
                <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Upsell Ready</p>
              </div>
            </div>
            {churnRisk > 0 && (
              <div className="mt-3 flex items-center gap-2 p-3 bg-red-500/10 rounded-xl border border-red-100">
                <AlertCircle className="w-4 h-4 text-[var(--brand-brick-ink)] flex-shrink-0" />
                <p className="text-xs text-red-700">
                  <strong>{churnRisk} client{churnRisk > 1 ? "s" : ""}</strong> at risk of churning. <button type="button" onClick={() => setActivePanel("pulse")} className="underline font-semibold">Review at-risk clients</button>
                </p>
              </div>
            )}
          </div>
        );
      })()}

      {/* Recent Activity */}
      <div className="grid lg:grid-cols-2 gap-6 stagger-children">
        <div className="bg-white rounded-xl border border-[var(--border)] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--muted)]">
            <h3 className="font-bold text-sm text-[var(--foreground)]">Recent Clients</h3>
            <span className="text-xs text-amber-ink font-medium">{recentClients?.length || 0} total</span>
          </div>
          {!recentClients || recentClients.length === 0 ? (
            <PanelEmptyState icon={<Users className="w-7 h-7" />} title="No clients yet" description="Add your first client to start building your roster." action={<Button type="button" size="sm" variant="outline" onClick={() => setActivePanel("clients")}>Add a client</Button>} />
          ) : recentClients.slice(0, 5).map(c => (
            <div key={c.id} className="flex items-center gap-3 px-5 py-3 border-t border-[var(--muted)] hover:bg-[var(--background)] transition-colors">
              <div className="w-8 h-8 rounded-full gradient-amber flex items-center justify-center text-[#221205] text-xs font-bold flex-shrink-0">
                {c.avatarInitials || c.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-[var(--foreground)] truncate">{c.name}</p>
                <p className="text-xs text-[var(--muted-foreground)] truncate">{c.service || "General Client"}</p>
              </div>
              <Badge className={`text-xs border-0 ${c.status === "active" ? "bg-green-500/10 text-green-600" : c.status === "prospect" ? "bg-yellow-50 text-yellow-600" : "bg-[var(--muted)] text-[var(--muted-foreground)]"}`}>
                {c.status}
              </Badge>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-xl border border-[var(--border)] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--muted)]">
            <h3 className="font-bold text-sm text-[var(--foreground)]">Upcoming Sessions</h3>
            <span className="text-xs text-amber-ink font-medium">{recentBookings?.length || 0} scheduled</span>
          </div>
          {!recentBookings || recentBookings.length === 0 ? (
            <PanelEmptyState icon={<Calendar className="w-7 h-7" />} title="No upcoming sessions" description="Create a booking to fill your schedule." action={<Button type="button" size="sm" variant="outline" onClick={() => setActivePanel("scheduling")}>New booking</Button>} />
          ) : recentBookings.slice(0, 5).map(b => (
            <div key={b.id} className="flex items-center gap-3 px-5 py-3 border-t border-[var(--muted)] hover:bg-[var(--background)] transition-colors">
              <div className="w-8 h-8 rounded-xl bg-[#D4922A]/10 flex items-center justify-center flex-shrink-0">
                <Calendar className="w-4 h-4 text-amber-ink" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-[var(--foreground)] truncate">{b.clientName}</p>
                <p className="text-xs text-[var(--muted-foreground)]">{formatBookingDate(b.date)} at {formatBookingTime(b.time)}</p>
              </div>
              <span className="text-xs text-[var(--muted-foreground)]">{b.duration}m</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


export { OverviewPanel };
