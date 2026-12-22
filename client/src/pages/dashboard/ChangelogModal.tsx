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

// ─── Changelog Modal ─────────────────────────────────────────────────────────
const CHANGELOG_VERSION = "1.4.4";
const CHANGELOG_KEY = `trueaxis_changelog_${CHANGELOG_VERSION}`;

function ChangelogModal() {
  const [open, setOpen] = useState(() => {
    try { return !localStorage.getItem(CHANGELOG_KEY); } catch { return true; }
  });
  const dismiss = () => {
    try { localStorage.setItem(CHANGELOG_KEY, "1"); } catch { /* private mode */ }
    setOpen(false);
  };
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="What's new">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={dismiss} aria-hidden="true" />
      <div className="relative bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto border border-[var(--border)]">
        <div className="flex items-center justify-between p-5 border-b border-[var(--muted)]">
          <div>
            <h2 className="font-extrabold text-[var(--foreground)] text-base">What's New in v{CHANGELOG_VERSION} 🎉</h2>
            <p className="text-xs text-[var(--muted-foreground)] mt-0.5">TrueAxis HQ — Latest Updates</p>
          </div>
          <button onClick={dismiss} className="p-2 rounded-lg hover:bg-[var(--muted)] transition-colors" aria-label="Close">
            <X className="w-4 h-4 text-[var(--muted-foreground)]" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          {([
            { emoji: "🛡️", title: "Adversarial Security Audit", desc: "A live attack suite now probes the production build on every release: two tenants attempting to read and mutate each other's data, forged and tampered session tokens, SQL-injection and XSS payloads, cross-origin request forgery, account lockout, and rate-limit exhaustion — all verified to fail safely. New this pass: server-side Origin validation joins SameSite=Lax as a second CSRF layer on every state-changing API call." },
            { emoji: "⭐", title: "Public Review Engine", desc: "Paste your Google review link once (Settings → Public Reviews) and completed jobs can ask for a public review in one tap — or automatically, 24h after completion. Strict anti-spam: one ask per job, one per client per 90 days, SMS only to opted-in clients, and an ask log that shows every send, failure, and skip honestly. Included on every plan." },
            { emoji: "🗳️", title: "QuickBooks Sync Vote", desc: "Native QuickBooks Online sync is built only when real demand exists: one tap in Integration Hub adds your company to the count (10+ paying companies triggers the build). Until then, QuickBooks-format CSV exports in Invoices keep your bookkeeper happy — and the honest counter shows exactly where demand stands." },
            { emoji: "🧾", title: "Materials in Job Costing", desc: "Link any purchase order to a job and receive it — the cost lands in the job's private costing automatically. Stock consumed onto a job is valued at what it cost when you used it, so later price changes never rewrite history. See the full roll-up in the job workspace and the portfolio cost report (with CSV export)." },
            { emoji: "🏷️", title: "QR Asset Labels", desc: "Print a QR label for any customer asset (Job Workspace → assets → QR label). Customers scan it to see the equipment's service history and request service in one tap — requests land in your queue with the asset already identified. Labels go dark the moment you deactivate the asset." },
            { emoji: "🤖", title: "AI Receptionist, Hardened", desc: "The voice agent now answers in English or Spanish (es-MX), always identifies itself as AI, transfers to your cell when a caller presses 0, and can be trusted to never invent prices or time slots. Say 'press zero' in your voice settings to turn it on." },
            { emoji: "🏦", title: "More Ways to Pay", desc: "Client checkouts now offer ACH bank debit, Klarna, and Afterpay alongside cards (when your Stripe account has them enabled), with automatic card-only fallback so checkout never breaks." },
            { emoji: "📱", title: "Fair-Use SMS Meter", desc: "Bundled SMS (50/500/2,000/5,000 by plan) is counted live with honest refusals at the cap. See your monthly usage in Integration Hub → SMS." },
            { emoji: "👆", title: "Touch & Type Polish", desc: "Every button now meets 24px+ tap standards, AI suggestions wrap cleanly on small screens, and footer links got roomier." },
            { emoji: "🔔", title: "Notification center", desc: "Review available app notifications from the bell menu." },
            { emoji: "⏱", title: "Time Tracking", desc: "Start/stop timer, log billable hours, and see summary stats per client." },
            { emoji: "🔁", title: "Recurring Invoices", desc: "Configure weekly, monthly, or custom invoice plans and review related records in Billing." },
            { emoji: "📄", title: "Contracts & Proposals", desc: "Write and manage proposals and invoices in one workspace." },
            { emoji: "🌐", title: "Client Portal", desc: "Clients can view owner-curated invoices and booking information through a token-scoped link." },
            { emoji: "📅", title: "iCal Export", desc: "Export a subscription calendar feed for compatible calendar apps." },
            { emoji: "💳", title: "Payment links", desc: "Create payment links for eligible invoices. Provider checkout and signed webhook handling require separate validation." },
            { emoji: "🤖", title: "Automation readiness", desc: "Configured rule drafts and maintenance routines are available for review; delivery and managed scheduling require separate validation." },
          ] as { emoji: string; title: string; desc: string }[]).map(item => (
            <div key={item.title} className="flex items-start gap-3">
              <span className="text-xl flex-shrink-0">{item.emoji}</span>
              <div>
                <p className="text-sm font-bold text-[var(--foreground)]">{item.title}</p>
                <p className="text-xs text-[var(--muted-foreground)] mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="px-5 pb-5">
          <button
            onClick={dismiss}
            className="w-full gradient-amber text-[#221205] font-semibold py-2.5 rounded-xl text-sm hover:opacity-90 transition-opacity"
          >
            Got it, let's go! 🚀
          </button>
        </div>
      </div>
    </div>
  );
}


export { ChangelogModal };
