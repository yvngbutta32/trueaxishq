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

// ─── Follow-Ups Panel ─────────────────────────────────────────────────────────
function FollowUpsPanel() {
  const utils = trpc.useUtils();
  const [fuTab, setFuTab] = useState<"emails" | "sequences">("emails");
  const [showGenerate, setShowGenerate] = useState(false);
  const [previewFollowUp, setPreviewFollowUp] = useState<any>(null);
  const [form, setForm] = useState({ clientName: "", clientEmail: "", service: "", context: "", tone: "professional" as "professional" | "friendly" | "motivational" });
  const setFollowFormField = useFormFields(setForm);
  const setFollowClientName  = setFollowFormField("clientName");
  const setFollowClientEmail = setFollowFormField("clientEmail");
  const setFollowService     = setFollowFormField("service");
  const setFollowContext     = setFollowFormField("context");
  const [fuConfirm, setFuConfirm] = useState<ConfirmState>(defaultConfirm);
  // Sequences
  const [showAddRule, setShowAddRule] = useState(false);
  const [ruleForm, setRuleForm] = useState({ triggerDays: 30, tone: "friendly" as "professional" | "friendly" | "motivational", context: "" });
  const setRuleFormField = useFormFields(setRuleForm);
  const setRuleContext = setRuleFormField("context");
  const { data: rules = [], isLoading: rulesLoading } = trpc.followUpRules.list.useQuery(undefined, { retry: 1 });
  const addRule = trpc.followUpRules.create.useMutation({ onSuccess: () => { utils.followUpRules.list.invalidate(); setShowAddRule(false); toast.success("Sequence rule created!"); }, onError: (e) => toast.error(e.message) });
  const deleteRule = trpc.followUpRules.delete.useMutation({ onSuccess: () => { utils.followUpRules.list.invalidate(); toast.success("Rule deleted."); }, onError: (e) => toast.error(e.message) });
  const toggleRule = trpc.followUpRules.update.useMutation({ onSuccess: () => utils.followUpRules.list.invalidate(), onError: (e) => toast.error(e.message) });

  const { data: followUpList, isLoading } = trpc.followUps.list.useQuery(undefined, { retry: 1 });
  const { data: clientList } = trpc.clients.list.useQuery({ search: "", status: "all" });

  const generate = trpc.followUps.generate.useMutation({
    onSuccess: (data) => {
      utils.followUps.list.invalidate();
      setPreviewFollowUp(data);
      setShowGenerate(false);
      if (data.generatedBy === "ai") toast.success("AI follow-up email generated!");
      else toast.info("AI is not configured — a standard follow-up template was created.");
    },
    onError: (e) => toast.error(e.message),
  });
  const markSent = trpc.followUps.markSent.useMutation({
    onSuccess: () => { utils.followUps.list.invalidate(); toast.success("Follow-up marked as sent."); },
    onError: (e) => toast.error(e.message),
  });
  const deleteFollowUp = trpc.followUps.delete.useMutation({
    onSuccess: () => { utils.followUps.list.invalidate(); toast.success("Follow-up deleted."); },
    onError: (e) => toast.error(e.message),
  });
  const sendEmailMut = trpc.followUps.sendEmail.useMutation({
    onSuccess: (data) => { utils.followUps.list.invalidate(); setPreviewFollowUp(null); data.emailSent ? toast.success("Follow-up email was accepted by configured SMTP.") : toast.info("Follow-up retained as a draft; no configured SMTP acceptance was recorded."); },
    onError: (e) => toast.error(e.message),
  });

  const [copied, setCopied] = useState(false);
  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => toast.error("Copy failed."));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[var(--foreground)]">AI Follow-Ups</h2>
          <p className="text-sm text-[var(--muted-foreground)]">Let AI write personalized follow-up emails for your clients</p>
        </div>
        {fuTab === "emails" ? (
          <Button variant="yellow" size="sm" className="gradient-amber text-[#221205] border-0 hover:opacity-90 gap-1.5" onClick={() => setShowGenerate(true)}>
            <Zap className="w-3.5 h-3.5" />Generate Email
          </Button>
        ) : (
          <Button variant="yellow" size="sm" className="gradient-amber text-[#221205] border-0 hover:opacity-90 gap-1.5" onClick={() => setShowAddRule(true)}>
            <Plus className="w-3.5 h-3.5" />New Rule
          </Button>
        )}
      </div>
      {/* Tab Bar */}
      <div className="flex gap-1 bg-[var(--muted)] rounded-xl p-1" role="tablist" aria-label="Follow-up type">
        {(["emails", "sequences"] as const).map(t => (
          <button key={t} type="button" role="tab" aria-selected={fuTab === t} onClick={() => setFuTab(t)}
            className={`flex-1 min-h-9 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] ${
              fuTab === t ? "bg-[#D4922A]/20 text-amber-ink" : "text-[var(--foreground-soft)] hover:text-[var(--foreground)]"
            }`}>
            {t === "sequences" ? "Auto-Sequences" : "AI Emails"}
          </button>
        ))}
      </div>

      {fuTab === "sequences" && (
        <div className="space-y-4">
          <div className="bg-gradient-to-r from-[#1B2D4F]/10 to-[#D4922A]/10 border border-[#1B2D4F]/20 rounded-xl p-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#1B2D4F] flex items-center justify-center text-white flex-shrink-0">
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-[var(--foreground)] text-sm">Automated Follow-Up Rules</h3>
                <p className="text-xs text-[var(--muted-foreground)] mt-1 leading-relaxed">
                  Active rules are checked with the hourly maintenance jobs. When a client has no booking in the chosen number of days, a follow-up draft is created and an email is attempted. The draft is marked sent only after configured SMTP accepts it; otherwise it stays in your list as a draft you can copy or send yourself.
                </p>
              </div>
            </div>
          </div>
          {rulesLoading ? (
            [...Array(2)].map((_, i) => <Skeleton key={i} className="h-16" />)
          ) : rules.length === 0 ? (
            <div className="bg-white rounded-xl border border-[var(--border)] text-center py-12 text-[var(--muted-foreground)]">
              <Zap className="w-8 h-8 mx-auto mb-3 opacity-30" />
              <p className="text-sm font-medium">No automation rules yet</p>
              <p className="text-xs mt-1">Create your first rule to start automating follow-ups.</p>
            </div>
          ) : (rules as Array<{ id: number; name: string; triggerDays: number; emailSubject: string; active: boolean }>).map(r => (
            <div key={r.id} className="bg-white rounded-xl border border-[var(--border)] p-4 flex items-center gap-3">
              <div className={`w-2 h-10 rounded-full flex-shrink-0 ${r.active ? "bg-green-400" : "bg-gray-200"}`} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-[var(--foreground)]">{r.name}</p>
                <p className="text-xs text-[var(--muted-foreground)] mt-0.5">Triggers after <span className="font-semibold text-amber-ink">{r.triggerDays} days</span> of no booking · {r.emailSubject}</p>
              </div>
              <div className="flex gap-1.5 flex-shrink-0">
                <button type="button" disabled={toggleRule.isPending} aria-pressed={r.active} aria-label={`${r.active ? "Pause" : "Activate"} rule ${r.name}`} onClick={() => toggleRule.mutate({ id: r.id, active: !r.active })} className={`min-h-9 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] ${r.active ? "bg-green-500/15 text-green-600 hover:bg-green-500/25" : "bg-[var(--muted)] text-[var(--foreground-soft)] hover:bg-white/12"}`}>
                  {r.active ? "Active" : "Paused"}
                </button>
                <button type="button" disabled={deleteRule.isPending} onClick={() => deleteRule.mutate({ id: r.id })} className="min-h-9 min-w-9 flex items-center justify-center rounded-lg hover:bg-red-500/100/10 text-[var(--foreground-soft)] hover:text-red-500 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]" aria-label={`Delete rule ${r.name}`}>
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
          {/* Add Rule Modal */}
          <Modal open={showAddRule} onClose={() => setShowAddRule(false)} title="New Automation Rule">
            <div className="space-y-4">
              <Field label="Rule Name *" value={ruleForm.context} onChange={setRuleContext} placeholder="e.g. 30-Day Re-engagement" required />
              <div>
                <label htmlFor="rule-trigger-days" className="block text-xs font-semibold text-[var(--muted-foreground)] mb-1.5">Trigger: No booking in</label>
                <div className="flex items-center gap-2">
                  <input id="rule-trigger-days" type="number" min={1} max={365} value={ruleForm.triggerDays} onChange={e => setRuleForm(p => ({ ...p, triggerDays: parseInt(e.target.value) || 30 }))}
                    className="form-input-light w-24 text-center" />
                  <span className="text-sm text-[var(--muted-foreground)]">days</span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted-foreground)] mb-1.5">Email Tone</label>
                <div className="grid grid-cols-3 gap-2">
                  {(["professional", "friendly", "motivational"] as const).map(t => (
                    <button key={t} type="button" aria-pressed={ruleForm.tone === t} onClick={() => setRuleForm(p => ({ ...p, tone: t }))}
                      className={`min-h-9 py-2 px-3 text-xs font-semibold rounded-xl border-2 transition-all capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] ${ruleForm.tone === t ? "border-[#D4922A] bg-[#D4922A]/10 text-amber-ink" : "border-[var(--border)] text-[var(--muted-foreground)] hover:border-[var(--border-strong)]"}`}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <Button variant="outline" className="flex-1" onClick={() => setShowAddRule(false)}>Cancel</Button>
                <Button variant="yellow" className="flex-1 gradient-amber text-[#221205] border-0 hover:opacity-90" onClick={() => addRule.mutate({ name: ruleForm.context || `${ruleForm.triggerDays}-Day Rule`, triggerDays: ruleForm.triggerDays, emailSubject: `Checking in — let's reconnect`, emailBody: `Hi {clientName}, I noticed it's been a while since we last connected. I'd love to catch up and see how things are going. Would you like to schedule a session?` })} disabled={addRule.isPending}>
                  {addRule.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Create Rule"}
                </Button>
              </div>
            </div>
          </Modal>
        </div>
      )}
      {fuTab === "emails" && <>
      {/* Info Card */}
      <div className="bg-gradient-to-r from-[#D4922A]/10 to-[#1B2D4F]/10 border border-[#D4922A]/20 rounded-xl p-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl gradient-amber flex items-center justify-center text-[#221205] flex-shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-[var(--foreground)] text-sm">How AI Follow-Ups Work</h3>
            <p className="text-xs text-[var(--muted-foreground)] mt-1 leading-relaxed">
              Select a client, choose a tone, and our AI writes a personalized follow-up email draft in seconds. Review it, then copy it or use Send Email. Email sends only when SMTP is configured and accepts it; otherwise the draft stays in your list.
            </p>
          </div>
        </div>
      </div>

      {/* List */}
      <div className="space-y-3">
        {isLoading ? (
          [...Array(3)].map((_, i) => <Skeleton key={i} className="h-20" />)
        ) : !followUpList || followUpList.length === 0 ? (
          <div className="bg-white rounded-xl border border-[var(--border)] text-center py-16 text-[var(--muted-foreground)]">
            <Mail className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="text-sm font-medium text-[var(--muted-foreground)]">No follow-ups generated yet</p>
            <p className="text-xs mt-1">Generate your first AI follow-up email above.</p>
          </div>
        ) : followUpList.map(f => (
          <div key={f.id} className="bg-white rounded-xl border border-[var(--border)] p-4 hover:border-[#D4922A]/30 transition-colors">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-bold text-[var(--foreground)]">{f.clientName}</p>
                  <Badge className={`text-xs border-0 ${f.status === "sent" ? "bg-green-500/10 text-green-600" : "bg-yellow-50 text-yellow-600"}`}>
                    {f.status}
                  </Badge>
                </div>
                <p className="text-xs text-[var(--muted-foreground)] mt-0.5 font-medium">{f.subject}</p>
                <p className="text-xs text-[var(--muted-foreground)] mt-1 line-clamp-2">{f.body}</p>
              </div>
              <div className="flex gap-1.5 flex-shrink-0">
                <button type="button" onClick={() => copyToClipboard(f.body)} className="min-h-9 min-w-9 flex items-center justify-center rounded-lg hover:bg-[#D4922A]/10 text-[var(--muted-foreground)] hover:text-amber-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]" aria-label={`Copy email body for ${f.clientName}`} title="Copy email body">
                  <Copy className="w-4 h-4" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => setPreviewFollowUp(f)} className="min-h-9 min-w-9 flex items-center justify-center rounded-lg hover:bg-[var(--muted)] text-[var(--muted-foreground)] hover:text-[var(--muted-foreground)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]" aria-label={`Preview email for ${f.clientName}`}>
                  <Eye className="w-4 h-4" aria-hidden="true" />
                </button>
                {f.status === "draft" && (
                  <button type="button" disabled={markSent.isPending} onClick={() => markSent.mutate({ id: f.id })} className="min-h-9 min-w-9 flex items-center justify-center rounded-lg hover:bg-green-500/10 text-[var(--muted-foreground)] hover:text-green-600 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]" aria-label={`Mark follow-up for ${f.clientName} as sent`}>
                    <Send className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                <button type="button" onClick={() => setFuConfirm({ open: true, title: "Delete Follow-Up?", description: "Delete this follow-up email? This cannot be undone.", onConfirm: () => deleteFollowUp.mutate({ id: f.id }) })} className="min-h-9 min-w-9 flex items-center justify-center rounded-lg hover:bg-red-500/100/10 text-[var(--foreground-soft)] hover:text-red-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]" aria-label={`Delete follow-up for ${f.clientName}`}>
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Generate Modal */}
      <Modal open={showGenerate} onClose={() => setShowGenerate(false)} title="Generate AI Follow-Up Email">
        <div className="space-y-4">
          <div>
            <label htmlFor="followup-client" className="block text-xs font-semibold text-[var(--muted-foreground)] mb-1.5">Select Client</label>
            <select id="followup-client" onChange={e => { const pid = parseInt(e.target.value, 10); const c = !isNaN(pid) ? clientList?.find(c => c.id === pid) : undefined; if (c) setForm(p => ({ ...p, clientName: c.name, clientEmail: c.email || "", service: c.service || "" })); }} className="form-input-light">
              <option value="">— Or enter manually below —</option>
              {clientList?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <Field label="Client Name *" value={form.clientName} onChange={setFollowClientName} placeholder="Jane Smith" required autoComplete="name" enterKeyHint="next" />
          <Field label="Client Email" value={form.clientEmail} onChange={setFollowClientEmail} placeholder="jane@example.com" type="email" autoComplete="email" enterKeyHint="next" />
          <Field label="Service / Context" value={form.service} onChange={setFollowService} placeholder="Business coaching, web design..." autoComplete="off" enterKeyHint="next" />
          <Field label="Additional Context (optional)" value={form.context} onChange={setFollowContext} placeholder="Last session was about goal-setting, they struggled with time management..." textarea enterKeyHint="done" />
          <div>
            <label className="block text-xs font-semibold text-[var(--muted-foreground)] mb-1.5">Email Tone</label>
            <div className="grid grid-cols-3 gap-2">
              {(["professional", "friendly", "motivational"] as const).map(t => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={form.tone === t}
                  onClick={() => setForm(p => ({ ...p, tone: t }))}
                  className={`min-h-9 py-2 px-3 text-xs font-semibold rounded-xl border-2 transition-all capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] ${form.tone === t ? "border-[#D4922A] bg-[#D4922A]/10 text-amber-ink" : "border-[var(--border)] text-[var(--muted-foreground)] hover:border-[var(--border-strong)]"}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => setShowGenerate(false)}>Cancel</Button>
            <Button variant="yellow" className="flex-1 gradient-amber text-[#221205] border-0 hover:opacity-90 gap-2" onClick={() => generate.mutate(form)} disabled={generate.isPending}>
              {generate.isPending ? <><Loader2 className="w-4 h-4 animate-spin" />Generating...</> : <><Zap className="w-4 h-4" />Generate</>}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Email Preview Modal */}
      <Modal open={!!previewFollowUp} onClose={() => setPreviewFollowUp(null)} title="Email Preview" wide>
        {previewFollowUp && (
          <div className="font-sans">
            {/* Email client header */}
            <div className="bg-[var(--background)] border border-[var(--border)] rounded-xl mb-4 overflow-hidden">
              <div className="px-4 py-2 border-b border-[var(--border)] flex items-center gap-2">
                <span className="text-[11px] font-bold text-[var(--foreground-soft)] uppercase tracking-wide w-14">From</span>
                <span className="text-sm text-[var(--foreground)]">Your business via TrueAxis HQ</span>
              </div>
              <div className="px-4 py-2 border-b border-[var(--border)] flex items-center gap-2">
                <span className="text-[11px] font-bold text-[var(--foreground-soft)] uppercase tracking-wide w-14">To</span>
                <span className="text-sm text-[var(--foreground)]">{previewFollowUp.clientEmail || previewFollowUp.clientName}</span>
              </div>
              <div className="px-4 py-2 flex items-center gap-2">
                <span className="text-[11px] font-bold text-[var(--foreground-soft)] uppercase tracking-wide w-14">Subject</span>
                <span className="text-sm font-semibold text-[var(--foreground)]">{previewFollowUp.subject}</span>
              </div>
            </div>

            {/* Email body — rendered as it will appear */}
            <div className="bg-white rounded-xl p-4 mb-4">
              <div className="bg-white rounded-lg border border-[var(--border)] overflow-hidden">
                {/* Top accent bar */}
                <div className="h-1 bg-[#D4922A]" />
                {/* Brand header */}
                <div className="px-5 py-4 border-b border-[var(--border)] flex items-center gap-3">
                  <div className="w-7 h-7 rounded-lg bg-[#D4922A] flex items-center justify-center">
                    <span className="text-white font-black text-xs">T</span>
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[var(--foreground)] leading-none">TrueAxis HQ</p>
                    <p className="text-[10px] text-[var(--foreground-soft)] mt-0.5">AI-Powered Business OS for Freelancers</p>
                  </div>
                </div>
                {/* Body */}
                <div className="px-5 py-5">
                  <h2 className="text-base font-bold text-[var(--foreground)] mb-2">{previewFollowUp.subject}</h2>
                  {previewFollowUp.body.split("\n").filter((l: string) => l.trim()).map((line: string, i: number) => (
                    <p key={i} className="text-sm text-[var(--muted-foreground)] leading-relaxed mb-2">{line}</p>
                  ))}
                </div>
                {/* Footer */}
                <div className="px-5 py-3 bg-[var(--background)] border-t border-[var(--border)]">
                  <p className="text-[10px] text-[var(--foreground-soft)] text-center">&copy; {new Date().getFullYear()} TrueAxis HQ &mdash; sent by your business</p>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-3">
              <Button className="flex-1 bg-[#D4922A] hover:bg-[#D4911A] text-[#221205] gap-2" onClick={() => copyToClipboard(previewFollowUp.body)}>
                {copied ? <><Check className="w-4 h-4" />Copied!</> : <><Copy className="w-4 h-4" />Copy Body</>}
              </Button>
              {previewFollowUp.clientEmail && previewFollowUp.status === "draft" && previewFollowUp.id && (
                <Button className="flex-1 bg-[#1B2D4F] hover:bg-[#2A3E63] text-white gap-2" onClick={() => sendEmailMut.mutate({ id: previewFollowUp.id })} disabled={sendEmailMut.isPending}>
                  {sendEmailMut.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Send className="w-4 h-4" />Send Email</>}
                </Button>
              )}
              {(!previewFollowUp.clientEmail || previewFollowUp.status !== "draft") && previewFollowUp.id && previewFollowUp.status === "draft" && (
                <Button variant="outline" className="flex-1 gap-2" onClick={() => { markSent.mutate({ id: previewFollowUp.id }); setPreviewFollowUp(null); }}>
                  <Send className="w-4 h-4" />Mark Sent
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
      </>
      }
      <ConfirmDialog
        open={fuConfirm.open}
        onOpenChange={(open) => !open && setFuConfirm(defaultConfirm)}
        title={fuConfirm.title}
        description={fuConfirm.description}
        onConfirm={() => { fuConfirm.onConfirm(); setFuConfirm(defaultConfirm); }}
        confirmLabel="Delete"
        variant="destructive"
      />
    </div>
  );
}


export { FollowUpsPanel };
