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
import { useAuth } from "@/_core/hooks/useAuth";
import AIAssistant from "@/components/AIAssistant";
import { HealthMonitor } from "@/components/HealthMonitor";
import { PanelErrorBoundary } from "@/components/PanelErrorBoundary";
import GlobalSearch from "@/components/GlobalSearch";
import { ThemeToggle } from "@/components/ThemeToggle";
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


const ClientPulsePanel = lazy(() => import("./ClientPulse"));
const TimeTrackingPanel = lazy(() => import("./TimeTracking"));
const Services = lazy(() => import("./Services"));
const Expenses = lazy(() => import("./Expenses"));
const Proposals = lazy(() => import("./Proposals"));
const Automations = lazy(() => import("./Automations"));
const BillingPanel = lazy(() => import("./BillingPanel"));
const JobPhotosPanel = lazy(() => import("./JobPhotosPanel"));
const InventoryPanel = lazy(() => import("./dashboard/InventoryPanel"));
const SubcontractorsPanel = lazy(() => import("./dashboard/SubcontractorsPanel"));
const ReportsPanel = lazy(() => import("./dashboard/ReportsPanel"));
const ImportPanel = lazy(() => import("./dashboard/ImportPanel"));
const SubAccountsPanel = lazy(() => import("./dashboard/SubAccountsPanel"));
const JobWorkspace = lazy(() => import("./JobWorkspace"));
const FieldMode = lazy(() => import("./FieldMode"));
const TeamOperations = lazy(() => import("./TeamOperations"));
const DispatchBoard = lazy(() => import("./DispatchBoard"));
const IntegrationHub = lazy(() => import("./IntegrationHub"));
const WorkflowWebhooks = lazy(() => import("./WorkflowWebhooks"));
const ExecutiveDashboard = lazy(() => import("./ExecutiveDashboard"));
const LaunchReadiness = lazy(() => import("./LaunchReadiness"));
const OutreachPanel = lazy(() => import("./OutreachPanel"));
const DealsPanel = lazy(() => import("./DealsPanel"));
const InsightsPanel = lazy(() => import("./InsightsPanel"));
// On-demand dashboard panels — lazy so the Dashboard route chunk stays lean.
const SettingsPanel = lazy(() => import("./dashboard/SettingsPanel").then(m => ({ default: m.SettingsPanel })));
const InvoicesPanel = lazy(() => import("./dashboard/InvoicesPanel").then(m => ({ default: m.InvoicesPanel })));
const ContractsPanel = lazy(() => import("./dashboard/ContractsPanel").then(m => ({ default: m.ContractsPanel })));
const TestimonialsPanel = lazy(() => import("./dashboard/TestimonialsPanel").then(m => ({ default: m.TestimonialsPanel })));
const SmartInboxPanel = lazy(() => import("./dashboard/SmartInboxPanel").then(m => ({ default: m.SmartInboxPanel })));
const AnalyticsPanel = lazy(() => import("./dashboard/AnalyticsPanel").then(m => ({ default: m.AnalyticsPanel })));


import { Sidebar } from "./dashboard/Sidebar";
import { ChangelogModal } from "./dashboard/ChangelogModal";
import { OverviewPanel } from "./dashboard/OverviewPanel";
import { ClientsPanel } from "./dashboard/ClientsPanel";
import { SchedulingPanel } from "./dashboard/SchedulingPanel";
import { FollowUpsPanel } from "./dashboard/FollowUpsPanel";
import { MobileQuickStats, MobileBottomNav } from "./dashboard/MobileNav";
import { type ActivePanel, type ConfirmState, defaultConfirm, LEGACY_PANEL_REDIRECTS, Skeleton, PanelSkeleton, Modal } from "./dashboard/shared";
import { useIdlePanelPrefetch } from "./dashboard/panelPrefetch";

const IDLE_PREFETCH_PANELS: ActivePanel[] = ["jobs", "billing", "field", "insights", "deals", "dispatch", "team", "inventory"];

// Panels accepted by ?panel= deep links: live panels plus legacy aliases that redirect.
const DEEP_LINK_PANELS: ActivePanel[] = ["overview","clients","scheduling","jobs","team","dispatch","integrations","webhooks","billing","outreach","deals","insights","settings","ai","photos","inventory","reports","import","subs","agency","executive","launch","field",
  "invoices","followups","analytics","pulse","contracts","time","inbox","testimonials","services","expenses","proposals","automations"];

function readPanelFromLocation(): ActivePanel {
  if (typeof window === "undefined") return "overview";
  const param = new URLSearchParams(window.location.search).get("panel");
  // Accept the older "schedule" spelling from stored notification links.
  const normalized = param === "schedule" ? "scheduling" : param;
  return normalized && (DEEP_LINK_PANELS as string[]).includes(normalized) ? (normalized as ActivePanel) : "overview";
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function Dashboard() {
  // Read ?panel= from URL on first render for deep-linking (e.g. /dashboard?panel=invoices)
  const [active, setActive] = useState<ActivePanel>(readPanelFromLocation);
  const activeRef = useRef<ActivePanel>(active);
  const notifRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem("trueaxis_sidebar_collapsed") === "1"; } catch { return false; }
  });
  const handleSetCollapsed = (v: boolean | ((prev: boolean) => boolean)) => {
    setCollapsed(prev => {
      const next = typeof v === "function" ? v(prev) : v;
      try { localStorage.setItem("trueaxis_sidebar_collapsed", next ? "1" : "0"); } catch {}
      return next;
    });
  };
  const [showNotifications, setShowNotifications] = useState(false);
  // Floating AI assistant — visible when user opens the AI panel or clicks the bubble
  const [aiVisible, setAiVisible] = useState(false);
  const [search, setSearch] = useState("");
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState>(defaultConfirm);
  const { user, isAuthenticated, loading } = useAuth();
  const [, navigate] = useLocation();
  const mainRef = useRef<HTMLDivElement>(null);
  const utils = trpc.useUtils();
  // Notifications — real-time bell
  const { data: notifList } = trpc.notifications.list.useQuery(undefined, { refetchInterval: 30_000, enabled: isAuthenticated });
  const { data: unreadData } = trpc.notifications.unreadCount.useQuery(undefined, { refetchInterval: 30_000, enabled: isAuthenticated });
  const { data: settings } = trpc.settings.get.useQuery(undefined, { enabled: isAuthenticated, retry: 1 });
  const markReadMutation = trpc.notifications.markRead.useMutation({ onSuccess: () => { utils.notifications.list.invalidate(); utils.notifications.unreadCount.invalidate(); } });
  const markAllReadMutation = trpc.notifications.markAllRead.useMutation({ onSuccess: () => { utils.notifications.list.invalidate(); utils.notifications.unreadCount.invalidate(); } });
  const dismissNotifMutation = trpc.notifications.dismiss.useMutation({ onSuccess: () => { utils.notifications.list.invalidate(); utils.notifications.unreadCount.invalidate(); } });
  const unreadCount = unreadData?.count ?? 0;

  // Switch panels, keep ?panel= in sync, and let browser Back/Forward walk panel history.
  const setActiveWithScroll = (panel: ActivePanel, historyMode: "push" | "replace" = "push") => {
    const changed = activeRef.current !== panel;
    activeRef.current = panel;
    setActive(panel);
    try {
      const url = panel === "overview" ? "/dashboard" : `/dashboard?panel=${encodeURIComponent(panel)}`;
      if (changed && historyMode === "push") window.history.pushState({ panel }, "", url);
      else window.history.replaceState({ panel }, "", url);
    } catch { /* history is unavailable (e.g. sandboxed iframe) — panel still switches */ }
    // AI panel is now embedded — no need to show floating widget when navigating there.
    // Respect reduced-motion preferences: jump instead of animating the scroll.
    const behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth";
    requestAnimationFrame(() => {
      mainRef.current?.scrollTo({ top: 0, behavior });
    });
  };

  // Browser Back/Forward between panels: follow the URL without adding history entries.
  useEffect(() => {
    const onPopState = () => {
      const next = readPanelFromLocation();
      activeRef.current = next;
      setActive(next);
      requestAnimationFrame(() => {
        mainRef.current?.scrollTo({ top: 0, behavior: "auto" });
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Close the notifications popover on Escape or a click outside it.
  useEffect(() => {
    if (!showNotifications) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShowNotifications(false); };
    const onPointer = (e: PointerEvent) => { if (notifRef.current && !notifRef.current.contains(e.target as Node)) setShowNotifications(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [showNotifications]);

  // Preserve legacy deep links without scheduling a state update during render.
  // Replace history so Back never returns to the alias and redirects again.
  useEffect(() => {
    const targetPanel = LEGACY_PANEL_REDIRECTS[active];
    if (targetPanel) setActiveWithScroll(targetPanel, "replace");
  // setActiveWithScroll intentionally performs a scroll after the state transition.
   
  }, [active]);

  // Update document title based on active panel
  useEffect(() => {
    const PANEL_TITLES: Record<ActivePanel, string> = {
            overview: "Dashboard — TrueAxis HQ",
      executive: "Operations — TrueAxis HQ",
      launch: "Launch Readiness — TrueAxis HQ",
      clients: "Clients — TrueAxis HQ",
      scheduling: "Scheduling — TrueAxis HQ",
      jobs: "Job Workspace — TrueAxis HQ",
      team: "Team & Capacity — TrueAxis HQ",
      dispatch: "Dispatch Board — TrueAxis HQ",
      field: "Field Mode — TrueAxis HQ",
      integrations: "Integration Hub — TrueAxis HQ",
      webhooks: "Workflow Webhooks — TrueAxis HQ",
      invoices: "Invoices — TrueAxis HQ",
      followups: "Follow-Ups — TrueAxis HQ",
      analytics: "Analytics — TrueAxis HQ",
      settings: "Settings — TrueAxis HQ",
      ai: "AI Assistant — TrueAxis HQ",
      pulse: "Client Pulse — TrueAxis HQ",
      contracts: "Contracts — TrueAxis HQ",
      time: "Time Tracker — TrueAxis HQ",
      inbox: "Inbox — TrueAxis HQ",
      testimonials: "Testimonials — TrueAxis HQ",
      services: "Services — TrueAxis HQ",
      expenses: "Expenses & P&L — TrueAxis HQ",
      proposals: "Proposals — TrueAxis HQ",
      automations: "Automations — TrueAxis HQ",
      billing: "Billing — TrueAxis HQ",
      outreach: "Outreach — TrueAxis HQ",
      deals: "Deals — TrueAxis HQ",
      insights: "Insights — TrueAxis HQ",
      photos: "Job Photos — TrueAxis HQ",
      inventory: "Inventory — TrueAxis HQ",
      subs: "Subcontractors — TrueAxis HQ",
      reports: "Custom Reports — TrueAxis HQ",
      import: "Import Data — TrueAxis HQ",
      agency: "Sub-Accounts — TrueAxis HQ",
    };
    document.title = PANEL_TITLES[active] ?? "Dashboard — TrueAxis HQ";
  }, [active]);

  // Global keyboard shortcuts: Cmd+K / Ctrl+K = search; Alt+1..9 = panel navigation
  useEffect(() => {
    const panels: ActivePanel[] = ["overview", "clients", "scheduling", "billing", "outreach", "deals", "insights", "import", "settings", "ai"];
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      const inInput = tag === "input" || tag === "textarea" || (e.target as HTMLElement)?.isContentEditable;
      // Cmd+K / Ctrl+K — open global search
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setGlobalSearchOpen(v => !v);
        return;
      }
      // Never steal plain keys or Alt+digits while the owner is typing in a field.
      if (inInput) return;
      // Alt+1..9 — panel navigation
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const idx = parseInt(e.key, 10) - 1;
        if (isNaN(idx) || idx < 0) return;
        if (idx >= 0 && idx < panels.length) {
          e.preventDefault();
          setActiveWithScroll(panels[idx]);
        }
        return;
      }
      // Single-key shortcuts when NOT in an input field
      if (!inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === "/") { e.preventDefault(); setGlobalSearchOpen(true); return; }
        if (e.key === "n" || e.key === "N") { e.preventDefault(); setActiveWithScroll("billing"); toast.info("Billing — Invoices, Time & Services", { duration: 2000 }); return; }
        if (e.key === "c" || e.key === "C") { e.preventDefault(); setActiveWithScroll("clients"); toast.info("Navigated to Clients — press + to add", { duration: 2000 }); return; }
        if (e.key === "b" || e.key === "B") { e.preventDefault(); setActiveWithScroll("scheduling"); toast.info("Navigated to Scheduling — press + to book", { duration: 2000 }); return; }
        if (e.key === "o" || e.key === "O") { e.preventDefault(); setActiveWithScroll("outreach"); toast.info("Outreach — Follow-Ups, Inbox & Automations", { duration: 2000 }); return; }
        if (e.key === "d" || e.key === "D") { e.preventDefault(); setActiveWithScroll("deals"); toast.info("Deals — Contracts & Proposals", { duration: 2000 }); return; }
        if (e.key === "i" || e.key === "I") { e.preventDefault(); setActiveWithScroll("insights"); toast.info("Insights — Analytics, Pulse & Expenses", { duration: 2000 }); return; }
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, []);

  useEffect(() => {
    if (!loading && !isAuthenticated) navigate("/");
  }, [loading, isAuthenticated, navigate]);

  // Handle Google Calendar OAuth callback params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("gcal_connected") === "1") {
      toast.success("Google Calendar connected successfully!");
      setActiveWithScroll("settings");
    } else if (params.get("gcal_error")) {
      const errMsg = params.get("gcal_error");
      toast.error(`Google Calendar connection failed: ${errMsg?.replace(/_/g, " ")}`);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  // Panel metadata — defined before any early returns to satisfy Rules of Hooks
  const panelTitles: Record<ActivePanel, string> = {
    overview: "Dashboard", executive: "Operations", launch: "Launch Readiness", clients: "Clients", scheduling: "Scheduling", jobs: "Job Workspace", team: "Team & Capacity", dispatch: "Dispatch Board", field: "Field Mode", integrations: "Integration Hub", webhooks: "Workflow Webhooks",
    invoices: "Invoices", followups: "Follow-Ups", analytics: "Analytics",
    settings: "Settings", ai: "AI Assistant", pulse: "Client Pulse",
    contracts: "Contracts", time: "Time Tracking",
    inbox: "Smart Inbox", testimonials: "Testimonials",
    services: "Services", expenses: "Expenses & P&L", proposals: "Proposals", automations: "Automations",
    billing: "Billing", outreach: "Outreach", deals: "Deals", insights: "Insights", photos: "Job Photos", inventory: "Inventory", reports: "Custom Reports", import: "Import Data", subs: "Subcontractors", agency: "Sub-Accounts",
  };
  const panelSubtitles: Record<ActivePanel, string> = {
    overview: "Your business at a glance",
    executive: "Cash, capacity, client decisions, and automation health",
    launch: "Complete each operational signal before sharing with clients",
    clients: "Manage relationships & contacts",
    scheduling: "Appointments & availability",
    jobs: "Run each job from approved work to proof and profit",
    team: "Capacity planning and accountable job ownership",
    dispatch: "Schedule service visits and coordinate the next field handoff",
    field: "Mobile-first time, proof, and client updates",
    integrations: "Provider readiness and truthful connection status",
    webhooks: "Signed event delivery to your approved operational endpoints",
    invoices: "Billing, payments & recurring",
    followups: "Automated client outreach",
    analytics: "Revenue & performance insights",
    settings: "Profile, branding & integrations",
    ai: "Your AI-powered business assistant",
    pulse: "Client health & engagement scores",
    contracts: "Proposals, contracts & e-sign",
    time: "Billable hours & invoice generation",
    inbox: "Unified client communications",
    testimonials: "Reviews & social proof",
    services: "Your packages & pricing catalog",
    expenses: "Track costs & view profit/loss",
    proposals: "Send scoped proposals to clients",
    automations: "Trigger actions automatically",
    billing: "Invoices, time tracking, recurring & service catalog",
    outreach: "Follow-ups, inbox & automation workflows",
        deals: "Contracts & proposals in one place",
    insights: "Analytics, client pulse & expenses",
    photos: "Upload & manage job photos, receipts & estimates",
    inventory: "Truck-level stock, purchase orders, and audit trail",
    reports: "Build, save, and export any view of your data",
    import: "Bring your data over from another system in one guided afternoon",
    agency: "Run isolated workspaces for your crews, locations, and managed clients",
    subs: "Zero-install subcontractor invites: private job links, no accounts required",
  };
  // useMemo ensures the panel JSX element is only recreated when `active` changes.
  // Without this, every Dashboard re-render (notification poll, search state, etc.)
  // returns a brand-new element reference, causing React to unmount+remount the
  // active panel and losing input focus mid-typing.
  const activePanel = useMemo(() => {
    switch (active) {
      case "overview": return <PanelErrorBoundary panelName="Overview"><OverviewPanel userName={user?.name || ""} setActivePanel={setActiveWithScroll} /></PanelErrorBoundary>;
      case "clients": return (
        <PanelErrorBoundary panelName="Clients">
          <PanelTabs
            defaultTab="clients"
            tabs={[
              { id: "clients",      label: "Clients",      icon: Users,    content: <ClientsPanel /> },
              { id: "testimonials", label: "Testimonials", icon: ThumbsUp, content: <TestimonialsPanel /> },
            ]}
          />
        </PanelErrorBoundary>
      );
      case "scheduling": return <PanelErrorBoundary panelName="Scheduling"><SchedulingPanel /></PanelErrorBoundary>;
      case "executive": return <PanelErrorBoundary panelName="Executive Operating Dashboard"><ExecutiveDashboard /></PanelErrorBoundary>;
      case "launch": return <PanelErrorBoundary panelName="Launch Readiness"><LaunchReadiness onNavigate={setActiveWithScroll} /></PanelErrorBoundary>;
      case "jobs": return <PanelErrorBoundary panelName="Job Workspace"><JobWorkspace /></PanelErrorBoundary>;
      case "team": return <PanelErrorBoundary panelName="Team Operations"><TeamOperations /></PanelErrorBoundary>;
      case "dispatch": return <PanelErrorBoundary panelName="Dispatch Board"><DispatchBoard /></PanelErrorBoundary>;
      case "field": return <PanelErrorBoundary panelName="Field Mode"><FieldMode /></PanelErrorBoundary>;
      case "integrations": return <PanelErrorBoundary panelName="Integration Hub"><IntegrationHub onOpenSettings={() => setActiveWithScroll("settings")} /></PanelErrorBoundary>;
      case "webhooks": return <PanelErrorBoundary panelName="Workflow Webhooks"><WorkflowWebhooks /></PanelErrorBoundary>;
      // Legacy deep links redirect through the effect above.
      case "invoices":
      case "followups":
      case "analytics":
      case "pulse":
      case "contracts":
      case "time":
      case "inbox":
      case "testimonials":
      case "services":
      case "expenses":
      case "proposals":
      case "automations": return null;
      case "settings": return <PanelErrorBoundary panelName="Settings"><SettingsPanel /></PanelErrorBoundary>;
      // ─── AI Assistant — full embedded chat panel ───────────────────────────
      case "ai": return (
        <PanelErrorBoundary panelName="AI Assistant">
          <div className="h-[calc(100vh-12rem)] min-h-[500px]">
            <AIAssistant
              visible={true}
              panelMode={true}
              onClose={() => {}}
              onNavigateToPanel={(panel) => setActiveWithScroll(panel as ActivePanel)}
              context={{ activePanel: "ai" }}
            />
          </div>
        </PanelErrorBoundary>
      );
      // ─── Consolidated panels ───────────────────────────────────────────────
      case "billing": return (
        <PanelErrorBoundary panelName="Billing">
          <BillingPanel
            invoicesPanel={<InvoicesPanel />}
            onInvoiceGenerated={() => setActiveWithScroll("billing")}
          />
        </PanelErrorBoundary>
      );
      case "outreach": return (
        <PanelErrorBoundary panelName="Outreach">
          <OutreachPanel
            followUpsPanel={<FollowUpsPanel />}
            inboxPanel={<SmartInboxPanel setActivePanel={setActiveWithScroll} />}
          />
        </PanelErrorBoundary>
      );
      case "deals": return (
        <PanelErrorBoundary panelName="Deals">
          <DealsPanel contractsPanel={<ContractsPanel />} />
        </PanelErrorBoundary>
      );
      case "insights": return (
        <PanelErrorBoundary panelName="Insights">
          <InsightsPanel analyticsPanel={<AnalyticsPanel />} />
        </PanelErrorBoundary>
      );
      case "photos": return (
        <PanelErrorBoundary panelName="Job Photos">
          <JobPhotosPanel />
        </PanelErrorBoundary>
      );
      case "subs": return <PanelErrorBoundary panelName="Subcontractors"><SubcontractorsPanel /></PanelErrorBoundary>;
      case "inventory": return (
        <PanelErrorBoundary panelName="Inventory">
          <InventoryPanel />
        </PanelErrorBoundary>
      );
      case "import": return (
        <PanelErrorBoundary panelName="Import Data">
          <ImportPanel />
        </PanelErrorBoundary>
      );
      case "agency": return (
        <PanelErrorBoundary panelName="Sub-Accounts">
          <SubAccountsPanel />
        </PanelErrorBoundary>
      );
      case "reports": return (
        <PanelErrorBoundary panelName="Custom Reports">
          <ReportsPanel />
        </PanelErrorBoundary>
      );
      default: return null;
    }
   
  }, [active, user?.name]);

  // Warm the highest-traffic panel chunks during idle time — by the time the
  // user clicks them, the chunk is cached and the switch is instant.
  useIdlePanelPrefetch(IDLE_PREFETCH_PANELS);

  // Loading state — placed AFTER all hooks to satisfy Rules of Hooks
  if (loading) return (
    <div className="min-h-screen bg-[var(--background)] flex items-center justify-center">
      <div className="text-center">
        <Loader2 className="w-8 h-8 text-amber-ink animate-spin mx-auto mb-3" />
        <p className="text-sm text-[var(--muted-foreground)]">Loading your dashboard...</p>
      </div>
    </div>
  );

  return (
    <div className="bg-[var(--background)] flex flex-col md:flex-row overflow-x-hidden w-full" style={{ height: '100dvh' }}>
      {/* Desktop Sidebar */}
      <div className="hidden md:block">
        <Sidebar active={active} setActive={setActiveWithScroll} collapsed={collapsed} setCollapsed={handleSetCollapsed} />
      </div>

      {/* Main Content */}
      <div
        ref={mainRef}
        className={`dash-canvas flex-1 min-w-0 transition-all duration-300 ${collapsed ? "md:ml-16" : "md:ml-60"} md:pb-8 overflow-y-auto overflow-x-hidden`}
        style={{ minHeight: 0 } as React.CSSProperties}
        tabIndex={-1}
      >
        {/* Announce the active panel to screen readers when it changes */}
        <div aria-live="polite" className="sr-only">{panelTitles[active]}</div>
        {/* Header */}
        <header className="sticky top-0 z-30 bg-[var(--card)]/90 backdrop-blur-md border-b border-[var(--border)] px-4 md:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Mobile logo + panel title */}
            <div className="flex items-center gap-2 md:hidden">
              <button
                type="button"
                onClick={() => setActiveWithScroll("overview")}
                aria-label="Go to Overview"
                title="Overview"
                className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
                style={{ background: "none", border: "none", minHeight: "auto", minWidth: "auto", padding: 0 }}
              >
                <img
                  src={TRUEAXIS_LOGO_URL}
                  alt="TrueAxis HQ — Dashboard"
                  className="h-7 w-auto object-contain"
                />
              </button>
              <span className="text-sm font-bold text-[var(--foreground)]">
                {panelTitles[active]}
              </span>
            </div>
            <div className="hidden md:block">
              <span className="mb-1 block h-[2px] w-6 rounded-full bg-[#D4922A]" aria-hidden="true" />
              <h1 className="text-base font-bold text-[var(--foreground)] leading-tight">{panelTitles[active]}</h1>
              <p className="text-xs text-[var(--foreground-soft)] leading-tight">{panelSubtitles[active]}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Home button */}
            <button
              type="button"
              onClick={() => navigate("/")}
              className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-medium text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
              aria-label="Home"
              title="Homepage"
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              <span>Home</span>
            </button>
            {/* Global Search Trigger — Cmd+K */}
            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              className="hidden md:flex items-center gap-2.5 px-3 py-2 rounded-xl border border-[var(--border)] bg-white hover:bg-[var(--background)] hover:border-[var(--border-strong)] transition-all group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
              title="Search (Cmd+K)"
              aria-label="Search everything (Ctrl or Cmd + K)"
              aria-keyshortcuts="Control+K Meta+K"
            >
              <Search className="w-3.5 h-3.5 text-[var(--muted-foreground)] group-hover:text-[var(--foreground)] transition-colors" aria-hidden="true" />
              <span className="text-sm text-[var(--muted-foreground)] group-hover:text-[var(--foreground)] transition-colors w-32 text-left">Search everything…</span>
              <kbd aria-hidden="true" className="flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--border-strong)] text-[10px] text-[var(--muted-foreground)] font-mono">
                <span className="text-[11px]">&#8984;</span>K
              </kbd>
            </button>
            {/* Mobile search icon */}
            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              className="md:hidden p-2 rounded-xl hover:bg-[var(--muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
              aria-label="Search everything"
            >
              <Search className="w-4 h-4 text-[var(--muted-foreground)]" />
            </button>

            {/* Light / dark mode toggle */}
            <ThemeToggle compact className="border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]" />
            {/* Health Monitor */}
            <HealthMonitor />
            {/* Notifications */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => { setShowNotifications(!showNotifications); if (!showNotifications && unreadCount > 0) markAllReadMutation.mutate(); }}
                className="relative p-2 rounded-xl hover:bg-[var(--muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
                aria-expanded={showNotifications}
                aria-controls="notifications-menu"
              >
                <Bell className="w-4 h-4 text-[var(--muted-foreground)]" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 w-2 h-2 bg-red-500/100 rounded-full" aria-hidden="true" />
                )}
              </button>
              {showNotifications && (
                <div id="notifications-menu" className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white rounded-xl shadow-2xl border border-[var(--border)] z-50 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
                    <p className="text-sm font-bold text-[var(--foreground)]">Notifications</p>
                    {(notifList?.length ?? 0) > 0 && (
                      <button onClick={() => markAllReadMutation.mutate()} className="text-xs text-amber-ink hover:underline font-medium">Mark all read</button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto">
                    {!notifList || notifList.length === 0 ? (
                      <div className="py-8 text-center">
                        <Bell className="w-8 h-8 text-[var(--muted-foreground)] mx-auto mb-2" />
                        <p className="text-xs text-[var(--muted-foreground)]">No notifications yet</p>
                      </div>
                    ) : (
                      notifList.map(n => (
                        <div key={n.id} className={`flex items-start gap-3 px-4 py-3 border-b border-[var(--muted)] hover:bg-[var(--background)] transition-colors ${!n.read ? 'bg-amber-50' : ''}`}>
                          <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${n.type === 'success' ? 'bg-green-400' : n.type === 'error' ? 'bg-red-400' : 'bg-blue-400'}`} />
                          <button
                            type="button"
                            onClick={() => {
                              setShowNotifications(false);
                              const targetPanel = n.link?.match(/[?&]panel=([^&]+)/)?.[1];
                              if (targetPanel) setActiveWithScroll(decodeURIComponent(targetPanel) as ActivePanel);
                              else if (n.link) navigate(n.link);
                            }}
                            className="flex-1 min-w-0 text-left rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
                            aria-label={`Open notification: ${n.title}`}
                          >
                            <p className="text-xs font-semibold text-[var(--foreground)] truncate">{n.title}</p>
                            <p className="text-xs text-[var(--muted-foreground)] mt-0.5 line-clamp-2">{n.body}</p>
                            <p className="text-[10px] text-[var(--muted-foreground)] mt-1">{new Date(n.createdAt).toLocaleString()}</p>
                          </button>
                          <button onClick={() => dismissNotifMutation.mutate({ id: n.id })} className="p-2 rounded hover:bg-white/12 transition-colors flex-shrink-0" aria-label="Dismiss">
                            <X className="w-3 h-3 text-[var(--muted-foreground)]" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Plan Badge */}
            {settings?.subscriptionStatus === "active" && (
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#D4922A]/15 text-amber-ink border border-[#D4922A]/30 capitalize">
                {settings.planId || "Pro"}
              </span>
            )}

            {/* User Avatar */}
            <button
              type="button"
              className="w-8 h-8 rounded-full overflow-hidden flex-shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
              aria-label={`Logged in as ${user?.name || "User"}${!((user as { avatarUrl?: string } | null)?.avatarUrl) ? ` ${user?.name?.slice(0, 2).toUpperCase() || "U"}` : ""}`}
              onClick={() => setActiveWithScroll("settings")}
              title="Go to Settings"
            >
              {(user as { avatarUrl?: string } | null)?.avatarUrl ? (
                <img src={(user as { avatarUrl?: string }).avatarUrl} alt="" aria-hidden="true" className="w-full h-full object-cover" />
              ) : (
                <div aria-hidden="true" className="w-full h-full gradient-amber flex items-center justify-center text-[#221205] text-xs font-bold">
                  {user?.name?.slice(0, 2).toUpperCase() || "U"}
                </div>
              )}
            </button>
          </div>
        </header>

        {/* Panel Content — pb-[130px] ensures content clears MobileQuickStats (~40px) + MobileBottomNav (~62px) + buffer on mobile */}
        <div className="p-4 md:p-6 max-w-6xl mx-auto w-full overflow-x-hidden pb-[130px] md:pb-6">
          <Suspense fallback={<PanelSkeleton />}>
            <div key={active} className="panel-in">{activePanel}</div>
          </Suspense>
        </div>
      </div>

      {/* Mobile Quick-Stats Strip — always visible above bottom nav */}
      <MobileQuickStats />
      {/* Mobile Bottom Nav */}
      <MobileBottomNav active={active} setActive={setActiveWithScroll} />
      {/* Floating AI Assistant — persists across all panels, draggable */}
      <AIAssistant
        visible={aiVisible}
        onClose={() => setAiVisible(false)}
      />

      {/* Global Confirm Dialog */}
      <ConfirmDialog
        open={confirm.open}
        onOpenChange={(open) => !open && setConfirm(defaultConfirm)}
        title={confirm.title}
        description={confirm.description}
        onConfirm={() => { confirm.onConfirm(); setConfirm(defaultConfirm); }}
        confirmLabel="Delete"
        variant="destructive"
      />

      {/* Global Search Modal — Cmd+K */}
      <GlobalSearch
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        onNavigate={(panel) => setActiveWithScroll(panel as ActivePanel)}
      />
    </div>
  );
}
 
