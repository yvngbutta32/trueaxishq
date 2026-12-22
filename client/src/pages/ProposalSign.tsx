/* ProposalSign — Public proposal signing page
 * Route: /proposal/:token
 * No auth required — accessible by the client via a secure token link
 */
import { useState } from "react";
import { useParams } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { PublicRecoveryState } from "@/components/PublicRecoveryState";
import { PublicNextSteps } from "@/components/PublicNextSteps";
import { PublicShell } from "@/components/PublicShell";
import { getProposalPackageSubtotal, parseProposalPackages } from "@shared/proposalPackages";
import {
  CheckCircle, FileText, AlertCircle, Loader2,
  PenLine, Calendar, DollarSign, User, Shield,
  Clock, ArrowRight, ThumbsUp
} from "lucide-react";

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; color: string; bg: string }> = {
    draft:    { label: "Draft",    color: "#94a3b8", bg: "rgba(148,163,184,0.1)" },
    sent:     { label: "Sent",     color: "#7290B8", bg: "rgba(114,144,184,0.1)"  },
    viewed:   { label: "Viewed",   color: "var(--brand-amber-ink)", bg: "rgba(212,146,42,0.1)"  },
    signed:   { label: "Signed",   color: "var(--brand-pine-ink)", bg: "rgba(30,107,69,0.1)"   },
    declined: { label: "Declined", color: "var(--brand-brick-ink)", bg: "rgba(192,57,43,0.1)"   },
  };
  const s = map[status] ?? map.draft;
  return (
    <span
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold"
      style={{ color: s.color, background: s.bg, border: `1px solid color-mix(in oklab, ${s.color} 20%, transparent)` }}
    >
      {status === "signed" && <CheckCircle className="w-3 h-3" />}
      {s.label}
    </span>
  );
}

export default function ProposalSign() {
  const params = useParams<{ token: string }>();
  const token = params.token ?? "";
  const [signatureName, setSignatureName] = useState("");
  const [signed, setSigned] = useState(false);
  const [nextSteps, setNextSteps] = useState<{ payUrl: string | null; bookingUrl: string | null; invoiceNumber: string | null }>({ payUrl: null, bookingUrl: null, invoiceNumber: null });
  const [agreementChecked, setAgreementChecked] = useState(false);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [declined, setDeclined] = useState(false);
  const [formError, setFormError] = useState("");

  const { data: proposal, isLoading, error } = trpc.proposals.getPublic.useQuery(
    { token },
    { enabled: !!token, retry: false }
  );

  const signMutation = trpc.proposals.sign.useMutation({
    onSuccess: (data) => {
      setNextSteps({ payUrl: data?.payUrl ?? null, bookingUrl: data?.bookingUrl ?? null, invoiceNumber: data?.invoiceNumber ?? null });
      setSigned(true);
      toast.success("Proposal signed successfully!");
    },
    onError: (err) => {
      toast.error(err.message || "Failed to sign proposal. Please try again.");
    },
  });

  const declineMutation = trpc.proposals.decline.useMutation({
    onSuccess: () => {
      setDeclined(true);
      toast.success("Your decision has been recorded.");
    },
    onError: (err) => toast.error(err.message || "Unable to record this decision. Please try again."),
  });

  const handleSign = () => {
    if (!signatureName.trim()) {
      setFormError("Please enter your full name to sign.");
      return;
    }
    if (!agreementChecked) {
      setFormError("Please confirm you agree to the terms.");
      return;
    }
    if (proposalPackages.length && !effectiveSelectedPackageId) {
      setFormError("Choose one proposal option before signing.");
      return;
    }
    setFormError("");
    signMutation.mutate({ token, signatureName: signatureName.trim(), selectedPackageId: effectiveSelectedPackageId ?? undefined });
  };

  const handleDecline = () => declineMutation.mutate({ token, reason: declineReason.trim() || undefined });

  // ── Loading ────────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="min-h-[100dvh] bg-[var(--muted)] flex items-center justify-center" role="status">
        <div className="text-center space-y-3">
          <Loader2 className="w-10 h-10 text-amber-ink animate-spin mx-auto" aria-hidden="true" />
          <p className="text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] text-sm">Loading proposal…</p>
        </div>
      </div>
    );
  }

  // ── Error ──────────────────────────────────────────────────────────────────
  if (error || !proposal) {
    return <PublicRecoveryState eyebrow="TrueAxis HQ proposal" title="This proposal link is unavailable" description="It may be expired, replaced, or copied incorrectly. Contact the sender to request a new secure link." privacyNote="For privacy, unavailable proposal links cannot be restored from this page." />;
  }

  // ── Already Signed ─────────────────────────────────────────────────────────
  if (signed || proposal.status === "signed") {
    // First signature returns the continuation from the sign mutation; a revisit
    // rebuilds it from getPublic so the client can still pay or self-schedule.
    const continuation = signed
      ? nextSteps
      : proposal.continuation
        ? { payUrl: proposal.continuation.paid ? null : proposal.continuation.payUrl, invoiceNumber: proposal.continuation.invoiceNumber, bookingUrl: proposal.continuation.bookingUrl }
        : { payUrl: null, invoiceNumber: null, bookingUrl: null };
    return (
      <PublicShell>
        <div className="p-8 space-y-5">
          <div className="w-20 h-20 rounded-full bg-green-500/10 border border-green-500/20 flex items-center justify-center mx-auto">
            <ThumbsUp className="w-10 h-10 text-green-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[var(--foreground)] mb-2">Proposal Signed!</h1>
            <p className="text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] text-sm">
              {proposal.status === "signed" && proposal.signatureName
                ? `Signed by ${proposal.signatureName}`
                : "You have successfully signed this proposal."}
            </p>
            {proposal.signedAt && (
              <p className="text-[color-mix(in oklab, var(--foreground) 35%, transparent)] text-xs mt-1">
                {new Date(proposal.signedAt).toLocaleString()}
              </p>
            )}
          </div>
          <div className="p-4 rounded-xl bg-white/4 border border-[var(--border)] text-left space-y-2">
            <p className="text-xs text-[color-mix(in oklab, var(--foreground) 40%, transparent)] font-semibold uppercase tracking-wider">Proposal Summary</p>
            <p className="text-[var(--foreground)] font-semibold">{proposal.title}</p>
            <p className="text-amber-ink font-bold text-lg">
              {proposal.currency} {parseFloat(String(proposal.total)).toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </p>
          </div>
          <PublicNextSteps
            payUrl={continuation.payUrl}
            paid={signed ? false : proposal.continuation?.paid}
            invoiceNumber={continuation.invoiceNumber}
            bookingUrl={continuation.bookingUrl}
          />
          <p className="text-[color-mix(in oklab, var(--foreground) 35%, transparent)] text-xs">
            The sender has been notified. They will be in touch shortly.
          </p>
        </div>
      </PublicShell>
    );
  }

  // ── Declined ───────────────────────────────────────────────────────────────
  if (declined || proposal.status === "declined") {
    return (
      <PublicShell>
        <div className="p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto">
            <AlertCircle className="w-8 h-8 text-red-400" />
          </div>
          <h1 className="text-xl font-bold text-[var(--foreground)]">Proposal Declined</h1>
          <p className="text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] text-sm">
            This proposal has been declined. Please contact the sender if you believe this is an error.
          </p>
        </div>
      </PublicShell>
    );
  }

  // ── Parse line items ───────────────────────────────────────────────────────
  let lineItems: { id: string; name: string; description?: string; qty: number; unitPrice: number; total: number }[] = [];
  try { lineItems = JSON.parse(proposal.lineItems || "[]"); } catch { lineItems = []; }
  const proposalPackages = parseProposalPackages(proposal.packageOptions);
  const recommendedPackageId = proposalPackages.find(option => option.recommended === true)?.id ?? null;
  const effectiveSelectedPackageId = selectedPackageId ?? recommendedPackageId;

  const subtotal = parseFloat(String(proposal.subtotal || "0"));
  const taxRate = parseFloat(String(proposal.taxRate || "0"));
  const total = parseFloat(String(proposal.total || "0"));
  const taxAmount = subtotal * (taxRate / 100);
  const selectedPackage = proposalPackages.find(option => option.id === effectiveSelectedPackageId) ?? null;
  const selectedPackageTotal = selectedPackage ? getProposalPackageSubtotal(selectedPackage) * (1 + taxRate / 100) : null;

  // ── Main view ──────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[var(--muted)] text-[var(--foreground)]">
      {/* Header */}
      <div className="border-b border-[var(--border)] bg-[var(--card)]/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#D4922A]/20 border border-[#D4922A]/30 flex items-center justify-center">
              <FileText className="w-4 h-4 text-amber-ink" />
            </div>
            <div>
              <p className="text-xs text-[color-mix(in oklab, var(--foreground) 40%, transparent)] font-medium">Proposal from TrueAxis HQ</p>
              <p className="text-sm font-semibold text-[var(--foreground)] truncate max-w-[200px] sm:max-w-none">{proposal.title}</p>
            </div>
          </div>
          <StatusBadge status={proposal.status} />
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">

        {/* Client greeting */}
        <div className="p-5 rounded-lg bg-white border border-[var(--border)]">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-full bg-[#D4922A]/15 border border-[#D4922A]/25 flex items-center justify-center shrink-0">
              <User className="w-5 h-5 text-amber-ink" />
            </div>
            <div>
              <p className="text-[var(--foreground)] font-semibold text-lg">Hi {proposal.clientName},</p>
              <p className="text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] text-sm mt-1">
                Please review the proposal below. Once you're ready, sign at the bottom to get started.
              </p>
            </div>
          </div>
        </div>

        {/* Meta row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[
            { icon: DollarSign, label: "Total Value", value: proposalPackages.length ? (selectedPackageTotal !== null ? `${proposal.currency} ${selectedPackageTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}` : "Choose an option") : `${proposal.currency} ${total.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, color: "var(--brand-amber-ink)" },
            { icon: Calendar, label: "Valid Until", value: proposal.validUntil ? new Date(proposal.validUntil + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "Open", color: "#7290B8" },
            { icon: Clock, label: "Status", value: proposal.status.charAt(0).toUpperCase() + proposal.status.slice(1), color: "var(--brand-pine-ink)" },
          ].map(({ icon: Icon, label, value, color }) => (
            <div key={label} className="p-3 rounded-xl bg-white border border-[var(--border)]">
              <div className="flex items-center gap-2 mb-1">
                <Icon className="w-3.5 h-3.5" style={{ color }} />
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[color-mix(in oklab, var(--foreground) 35%, transparent)]">{label}</span>
              </div>
              <p className="text-sm font-bold text-[var(--foreground)]">{value}</p>
            </div>
          ))}
        </div>

        {/* Scope of Work */}
        {proposal.scope && (
          <div className="p-5 rounded-lg bg-white border border-[var(--border)] space-y-3">
            <h2 className="text-sm font-bold text-[var(--foreground)] uppercase tracking-wider">Scope of Work</h2>
            <div className="prose prose-sm prose-invert max-w-none">
              <p className="text-[color-mix(in oklab, var(--foreground) 70%, transparent)] text-sm leading-relaxed whitespace-pre-wrap">{proposal.scope}</p>
            </div>
          </div>
        )}

        {proposalPackages.length > 0 && (
          <section className="rounded-lg border border-violet-200 bg-violet-50/55 p-5">
            <div className="flex items-start gap-3"><div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-violet-200 bg-violet-100"><FileText className="h-4 w-4 text-violet-700" /></div><div><h2 className="text-sm font-bold uppercase tracking-wider text-violet-950">Choose your proposal option</h2><p className="mt-1 text-sm text-violet-950/70">Select one option to review and sign. Selection is recorded with your signature.</p></div></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[...proposalPackages].map(option => ({ ...option, computedSubtotal: getProposalPackageSubtotal(option) })).sort((a, b) => a.computedSubtotal - b.computedSubtotal).map((option, index, sorted) => { const optionSubtotal = option.computedSubtotal; const optionTax = optionSubtotal * (taxRate / 100); const optionTotal = optionSubtotal + optionTax; const selected = effectiveSelectedPackageId === option.id; const recommended = option.recommended === true; const tierLabel = sorted.length >= 2 ? (index === 0 ? "Good" : index === sorted.length - 1 ? "Best" : "Better") : null; return <button key={option.id} type="button" onClick={() => setSelectedPackageId(option.id)} aria-pressed={selected} aria-label={`${option.name}${tierLabel ? `, ${tierLabel} option` : ""}${recommended ? ", recommended" : ""}`} className={`relative rounded-xl border p-4 text-left transition focus:outline-none focus:ring-2 focus:ring-violet-400 ${selected ? "border-violet-500 bg-white" : recommended ? "border-violet-300 bg-[color-mix(in_oklab,var(--card)_80%,transparent)] hover:border-violet-400" : "border-violet-200 bg-[color-mix(in_oklab,var(--card)_70%,transparent)] hover:border-violet-300"}`}><div className="flex items-center gap-2">{tierLabel && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-700">{tierLabel}</span>}{recommended && <span className="rounded-full bg-[#D4922A] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#221205]">Recommended</span>}</div><div className="mt-2 flex items-start justify-between gap-3"><p className="font-semibold text-[var(--foreground)]">{option.name}</p><span className={`mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 ${selected ? "border-violet-600 bg-violet-600 shadow-[inset_0_0_0_2px_white]" : "border-violet-300"}`} aria-hidden="true" /></div>{option.description && <p className="mt-2 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{option.description}</p>}<ul className="mt-3 space-y-1.5 border-t border-violet-100 pt-3">{option.lineItems.map(item => <li key={item.id} className="flex justify-between gap-3 text-xs text-[color-mix(in oklab, var(--foreground) 72%, transparent)]"><span>{item.name}{item.qty > 1 ? ` × ${item.qty}` : ""}</span><span>{proposal.currency} {item.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></li>)}</ul><div className="mt-3 flex justify-between border-t border-violet-100 pt-3 text-sm font-bold text-violet-950"><span>Total{taxRate > 0 ? ` incl. ${taxRate}% tax` : ""}</span><span>{proposal.currency} {optionTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div></button>; })}</div>
          </section>
        )}

        {/* Line Items */}
        {lineItems.length > 0 && (
          <div className="rounded-lg bg-white border border-[var(--border)] overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border)]">
              <h2 className="text-sm font-bold text-[var(--foreground)] uppercase tracking-wider">Deliverables & Pricing</h2>
            </div>
            <div className="divide-y divide-white/5">
              {lineItems.map((li) => (
                <div key={li.id} className="px-5 py-3 flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-[var(--foreground)]">{li.name}</p>
                    {li.description && <p className="text-xs text-[color-mix(in oklab, var(--foreground) 45%, transparent)] mt-0.5">{li.description}</p>}
                    <p className="text-xs text-[color-mix(in oklab, var(--foreground) 35%, transparent)] mt-0.5">{li.qty} × {proposal.currency} {li.unitPrice.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                  </div>
                  <p className="text-sm font-bold text-[var(--foreground)] shrink-0">
                    {proposal.currency} {li.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </p>
                </div>
              ))}
            </div>
            {/* Totals */}
            <div className="px-5 py-4 border-t border-[var(--border)] space-y-2 bg-white/2">
              <div className="flex justify-between text-sm text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">
                <span>Subtotal</span>
                <span>{proposal.currency} {subtotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
              {taxRate > 0 && (
                <div className="flex justify-between text-sm text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)]">
                  <span>Tax ({taxRate}%)</span>
                  <span>{proposal.currency} {taxAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-[var(--foreground)] pt-2 border-t border-[var(--border)]">
                <span>Total</span>
                <span className="text-amber-ink">{proposal.currency} {total.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
            </div>
          </div>
        )}

        {/* Notes */}
        {proposal.notes && (
          <div className="p-5 rounded-lg bg-white border border-[var(--border)] space-y-2">
            <h2 className="text-sm font-bold text-[var(--foreground)] uppercase tracking-wider">Additional Notes</h2>
            <p className="text-[color-mix(in oklab, var(--foreground) 60%, transparent)] text-sm leading-relaxed whitespace-pre-wrap">{proposal.notes}</p>
          </div>
        )}

        <section className="rounded-lg border border-slate-200 bg-slate-50/70 p-5">
          {!declineOpen ? <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-sm font-semibold text-[var(--foreground)]">Need to pass on this proposal?</h2><p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 58.0%, transparent)]">You can record a decline instead of signing. An optional note is shared only with the proposal owner.</p></div><Button type="button" variant="outline" onClick={() => setDeclineOpen(true)} aria-expanded={declineOpen} aria-controls="proposal-decline-panel" className="border-slate-300 text-slate-700 hover:bg-slate-100">Decline proposal</Button></div> : <div id="proposal-decline-panel"><h2 className="text-sm font-semibold text-[var(--foreground)]">Confirm decline</h2><p className="mt-1 text-xs leading-5 text-[color-mix(in oklab, var(--foreground) 58.0%, transparent)]">This records a final decline for this secure proposal link. You may include an optional note for the owner.</p><textarea aria-label="Optional note for the proposal owner" value={declineReason} onChange={event => setDeclineReason(event.target.value)} maxLength={1000} rows={3} placeholder="Optional note" className="mt-3 w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:ring-2 focus:ring-slate-300" /><div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => { setDeclineOpen(false); setDeclineReason(""); }} disabled={declineMutation.isPending}>Keep reviewing</Button><Button type="button" onClick={handleDecline} disabled={declineMutation.isPending} className="bg-slate-700 text-white hover:bg-slate-800">{declineMutation.isPending ? "Recording…" : "Confirm decline"}</Button></div></div>}
        </section>

        {/* Signature Section */}
        <div className="p-5 rounded-lg bg-white border border-[#D4922A]/25 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#D4922A]/15 border border-[#D4922A]/25 flex items-center justify-center">
              <PenLine className="w-4 h-4 text-amber-ink" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--foreground)]">Electronic Signature</h2>
              <p className="text-xs text-[color-mix(in oklab, var(--foreground) 45%, transparent)]">Type your full name to record acceptance of this proposal</p>
            </div>
          </div>

          <div>
            <label htmlFor="proposal-signature-name" className="block text-xs font-semibold text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] mb-2">Full Name *</label>
            <input
              id="proposal-signature-name"
              type="text"
              value={signatureName}
              onChange={e => { setSignatureName(e.target.value); if (formError) setFormError(""); }}
              placeholder="e.g. Jane Smith"
              autoComplete="name"
              aria-required="true"
              className="w-full px-4 py-3 rounded-xl bg-white border border-gray-300 text-[var(--foreground)] placeholder-gray-400 text-sm focus:outline-none focus:border-[#D4922A] focus:ring-2 focus:ring-[#D4922A]/30 transition-all"
              onKeyDown={e => { if (e.key === "Enter") handleSign(); }}
            />
            {signatureName.trim() && (
              <p className="mt-2 text-amber-ink font-serif text-xl italic pl-1">{signatureName}</p>
            )}
          </div>

          <label className="flex items-start gap-3 cursor-pointer group">
            <input
              type="checkbox"
              checked={agreementChecked}
              onChange={e => { setAgreementChecked(e.target.checked); if (formError) setFormError(""); }}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 mt-0.5 transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-[#D4922A] peer-focus-visible:ring-offset-2 ${
                agreementChecked
                  ? "bg-[#D4922A] border-[#D4922A]"
                  : "border-gray-400 bg-white group-hover:border-[#D4922A]/70"
              }`}
            >
              {agreementChecked && <CheckCircle className="w-3 h-3 text-white" />}
            </span>
            <span className="text-xs text-[color-mix(in oklab, var(--foreground) 55.0%, transparent)] leading-relaxed">
              I have reviewed the scope of work and pricing outlined in this proposal and want the sender to record my acceptance in TrueAxis HQ.
            </span>
          </label>

          {formError && <p role="alert" className="text-xs font-semibold text-red-700">{formError}</p>}

          <Button
            onClick={handleSign}
            disabled={signMutation.isPending || !signatureName.trim() || !agreementChecked || (proposalPackages.length > 0 && !effectiveSelectedPackageId)}
            className="w-full py-3 rounded-xl font-bold text-sm gap-2 transition-all"
            style={{
              background: signatureName.trim() && agreementChecked && (!proposalPackages.length || effectiveSelectedPackageId) ? "linear-gradient(135deg, #D4922A, #e1c07e)" : undefined,
              opacity: signatureName.trim() && agreementChecked && (!proposalPackages.length || effectiveSelectedPackageId) ? 1 : 0.5,
            }}
          >
            {signMutation.isPending ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Signing…</>
            ) : (
              <><PenLine className="w-4 h-4" /> Sign & Accept Proposal <ArrowRight className="w-4 h-4" /></>
            )}
          </Button>
        </div>

        {/* Trust footer */}
        <div className="flex items-center justify-center gap-2 text-[color-mix(in oklab, var(--foreground) 30%, transparent)] text-xs pb-8">
          <Shield className="w-3.5 h-3.5" />
          <span>Secure proposal link · Acceptance is recorded in TrueAxis HQ</span>
        </div>
      </div>
    </div>
  );
}
