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

import { type ActivePanel, type ConfirmState, type LineItem, Field, FREQUENCY_LABELS, FREQUENCY_COLORS, defaultConfirm, LEGACY_PANEL_REDIRECTS, getGreeting, formatCurrency, formatDate, formatBookingDate, formatBookingTime, Skeleton, Modal, useFormField, LineItemRow } from "./shared";

// ─── Testimonials Panel ────────────────────────────────────────────────────────
function TestimonialsPanel() {
  const utils = trpc.useUtils();
  const [tab, setTab] = useState<"pending" | "approved" | "rejected" | "request">("pending");
  const [form, setForm] = useState({ clientName: "", clientEmail: "", serviceName: "" });
  const setTestiFormField = useFormFields(setForm);
  const setTestiClientName  = setTestiFormField("clientName");
  const setTestiClientEmail = setTestiFormField("clientEmail");
  const setTestiServiceName = setTestiFormField("serviceName");
  const [sending, setSending] = useState(false);
  const [requestLink, setRequestLink] = useState<string | null>(null);

  const { data: list = [], isLoading, isError, refetch } = trpc.testimonials.list.useQuery(undefined, { retry: 1 });
  const reviewMut = trpc.testimonials.review.useMutation({ onSuccess: () => { utils.testimonials.list.invalidate(); toast.success("Done!"); }, onError: (e) => toast.error(e.message) });
  const requestMut = trpc.testimonials.request.useMutation({
    onSuccess: (data) => {
      setRequestLink(`${window.location.origin}/testimonial/${data.token}`);
      setForm({ clientName: "", clientEmail: "", serviceName: "" });
      setSending(false);
      toast.success("Testimonial request created. Copy the private link below to share it yourself.");
    },
    onError: (e) => { toast.error(e.message); setSending(false); },
  });

  const filtered = list.filter(t => {
    if (tab === "pending") return ["requested", "submitted"].includes(t.status);
    return t.status === tab;
  });

  const statusColors: Record<string, string> = {
    requested: "bg-[#1B2D4F]/10 text-[var(--brand-navy-ink)]",
    submitted: "bg-amber-500/15 text-amber-ink",
    approved: "bg-green-500/15 text-green-600",
    rejected: "bg-[var(--muted)] text-[var(--foreground-soft)]",
  };

  return (
    <div className="max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-bold text-[var(--foreground)]">Testimonials</h2>
          <p className="text-sm text-[var(--foreground-soft)] mt-0.5">Request, review, and publish client testimonials</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-5 flex-wrap" role="tablist" aria-label="Testimonial status">
        {(["pending", "approved", "rejected", "request"] as const).map(t => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`min-h-9 px-4 py-1.5 rounded-full text-sm font-medium capitalize transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2 ${
              tab === t ? "bg-[#D4922A] text-[#221205]" : "bg-white border border-[var(--border)] text-[var(--muted-foreground)] hover:border-[#D4922A]"
            }`}>
            {t === "request" ? "+ New Request" : t}
            {t === "pending" && list.filter(x => ["requested","submitted"].includes(x.status)).length > 0 && (
              <span className="ml-1.5 bg-white/30 text-xs px-1.5 py-0.5 rounded-full">
                {list.filter(x => ["requested","submitted"].includes(x.status)).length}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === "request" ? (
        <div className="bg-white rounded-xl border border-[var(--border)] p-6 space-y-4 max-w-lg">
          <h3 className="font-semibold text-[var(--foreground)]">Send Testimonial Request</h3>
          <p className="text-xs leading-5 text-[var(--muted-foreground)]">This creates a private review link. The client gets an email only when SMTP is configured and accepts it, so you can always copy the link and share it yourself.</p>
          <div className="space-y-3">
            <div>
              <label htmlFor="testi-client-name" className="block text-xs font-semibold text-[var(--muted-foreground)] mb-1.5">Client Name *</label>
              <input id="testi-client-name" value={form.clientName} onChange={e => setTestiClientName(e.target.value)}
                placeholder="Jane Smith" className="form-input-light" />
            </div>
            <div>
              <label htmlFor="testi-client-email" className="block text-xs font-semibold text-[var(--muted-foreground)] mb-1.5">Client Email *</label>
              <input id="testi-client-email" type="email" maxLength={320} value={form.clientEmail} onChange={e => setTestiClientEmail(e.target.value)}
                placeholder="jane@example.com" className="form-input-light" />
            </div>
            <div>
              <label htmlFor="testi-service-name" className="block text-xs font-semibold text-[var(--muted-foreground)] mb-1.5">Service Name</label>
              <input id="testi-service-name" value={form.serviceName} onChange={e => setTestiServiceName(e.target.value)}
                placeholder="Brand Strategy Session" className="form-input-light" />
            </div>
          </div>
          <Button
            type="button"
            onClick={() => { setSending(true); requestMut.mutate({ ...form, origin: window.location.origin }); }}
            disabled={!form.clientName.trim() || !form.clientEmail.trim() || sending}
            className="w-full bg-[#D4922A] hover:bg-[#D4911A] text-[#221205]">
            {sending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Creating…</> : "Create Request"}
          </Button>
          {requestLink && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
              <p className="text-xs font-semibold text-emerald-900">Private review link ready</p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input readOnly aria-label="Private review link" value={requestLink} className="form-input-light min-w-0 flex-1 text-xs" onFocus={e => e.currentTarget.select()} />
                <Button type="button" size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(requestLink).then(() => toast.success("Review link copied.")).catch(() => toast.info(requestLink))} className="min-h-9">Copy link</Button>
              </div>
              <p className="mt-2 text-[11px] text-emerald-900/80">Anyone with this link can submit the review. Share it only with your client.</p>
            </div>
          )}
        </div>
      ) : isLoading ? (
        <div className="space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="h-24 bg-white rounded-xl animate-pulse" />)}</div>
      ) : isError ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-8 text-center">
          <p className="font-semibold text-[var(--brand-brick-ink)]">Could not load testimonials.</p>
          <Button type="button" size="sm" variant="outline" className="mt-4" onClick={() => void refetch()}>Try again</Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16">
          <ThumbsUp className="w-12 h-12 text-[var(--muted-foreground)] mx-auto mb-3" aria-hidden="true" />
          <p className="text-[var(--foreground-soft)] font-medium">No {tab} testimonials yet</p>
          <p className="text-sm text-[var(--foreground-soft)] mt-1">Ask a client for a review and their response appears here for approval.</p>
          <Button type="button" size="sm" variant="outline" className="mt-4" onClick={() => setTab("request")}>Request a testimonial</Button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(t => (
            <div key={t.id} className="bg-white rounded-xl border border-[var(--border)] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <p className="font-semibold text-[var(--foreground)] text-sm">{t.clientName}</p>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize ${statusColors[t.status] ?? "bg-[var(--muted)] text-[var(--foreground-soft)]"}`}>{t.status}</span>
                  </div>
                  {t.rating && (
                    <div className="flex gap-0.5 mb-1.5" role="img" aria-label={`${t.rating} out of 5 stars`}>
                      {[1,2,3,4,5].map(s => <Star key={s} aria-hidden="true" className={`w-3.5 h-3.5 ${s <= t.rating! ? "fill-[#D4922A] text-amber-ink" : "text-[var(--muted-foreground)]"}`} />)}
                    </div>
                  )}
                  {t.body && <p className="text-sm text-[var(--muted-foreground)] line-clamp-3">"{t.body}"</p>}
                  {!t.body && <p className="text-xs text-[var(--foreground-soft)] italic">Awaiting response…</p>}
                  <p className="text-[10px] text-[var(--foreground-soft)] mt-1.5">{new Date(t.createdAt).toLocaleDateString()}</p>
                </div>
                {t.status === "submitted" && (
                  <div className="flex gap-2 flex-shrink-0">
                    <Button type="button" size="sm" aria-label={`Approve testimonial from ${t.clientName}`} onClick={() => reviewMut.mutate({ id: t.id, action: "approve" })} disabled={reviewMut.isPending}
                      className="min-h-9 bg-green-500/100 hover:bg-green-600 text-white text-xs px-3">Approve</Button>
                    <Button type="button" size="sm" variant="outline" aria-label={`Reject testimonial from ${t.clientName}`} onClick={() => reviewMut.mutate({ id: t.id, action: "reject" })} disabled={reviewMut.isPending}
                      className="min-h-9 text-xs px-3">Reject</Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


export { TestimonialsPanel };
