import { CheckCircle2, CircleAlert, ExternalLink, Mail, CalendarDays, CreditCard, Building2, Link2, Rocket, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";

interface Props { onNavigate?: (panel: "settings" | "billing" | "scheduling" | "clients") => void; }

export default function LaunchReadiness({ onNavigate }: Props) {
  const { data, isLoading, isError, refetch, isFetching } = trpc.settings.launchReadiness.useQuery();
  const { data: preflight, isLoading: preflightLoading, isError: preflightError, refetch: refetchPreflight } = trpc.settings.clientExperiencePreflight.useQuery();

  if (isLoading) {
    return (
      <div className="space-y-5">
        <div className="h-10 w-72 animate-pulse rounded-xl bg-slate-100" />
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 5 }).map((_, index) => <div key={index} className="h-36 animate-pulse rounded-lg bg-slate-100" />)}
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-lg bg-rose-50 p-6 text-rose-800" role="alert">
        <p className="font-semibold">Unable to load launch readiness.</p>
        <p className="mt-1 text-sm text-rose-700">Check your connection and try again.</p>
        <Button type="button" variant="outline" onClick={() => void refetch()} disabled={isFetching} className="mt-4 border-rose-300 bg-white text-rose-800 hover:bg-rose-100">
          {isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />}
          {isFetching ? "Retrying…" : "Try again"}
        </Button>
      </div>
    );
  }

  const steps = [
    { id: "business", label: "Business profile", detail: data.business.configured ? `${data.business.name ?? "Business"} profile is ready.` : "Add your business name and website so clients know who they are working with.", configured: data.business.configured, icon: Building2, action: "Open Settings", panel: "settings" as const },
    { id: "booking", label: "Booking page", detail: data.booking.configured ? `Your public booking link is ready at /book/${data.booking.username}.` : "Set your booking handle and at least one service before sharing a booking link.", configured: data.booking.configured, icon: CalendarDays, action: "Open Scheduling", panel: "scheduling" as const },
    { id: "portal", label: "Client Portal", detail: data.portal.configured ? "At least one secure client portal link is active." : "Create a client portal link when you want to share billing, milestones, photos, and messages.", configured: data.portal.configured, icon: Link2, action: "Open Clients", panel: "clients" as const },
    { id: "payments", label: "Payments", detail: data.payments.configured ? "Stripe credentials are present. Run a test checkout before charging customers." : "Connect a payment provider before inviting paying customers.", configured: data.payments.configured, icon: CreditCard, action: "Open Billing", panel: "billing" as const },
    { id: "email", label: "Transactional email", detail: data.email.configured ? `SMTP is configured${data.email.sender ? ` for ${data.email.sender}` : ""}${data.email.secure ? " with implicit TLS." : " with STARTTLS."}` : `SMTP is optional for testing, but required to send real booking, invoice, reset, and reminder emails.${data.email.issues?.length ? ` Missing or invalid: ${data.email.issues.join(", ")}.` : ""}`, configured: data.email.configured, icon: Mail, action: "See setup guide", panel: "settings" as const },
  ];
  const complete = steps.filter(step => step.configured).length;
  const nextStep = steps.find(step => !step.configured) ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      <header className="rounded-xl bg-[#1C2333] p-6 text-white sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#f5c36d]">Launch control</p>
            <h1 className="mt-2 text-3xl font-bold">Launch Readiness Center</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/70">Use this operational checklist to finish the essentials before sharing TrueAxis HQ with paying clients. It never exposes credentials or secret values.</p>
          </div>
          <div className="rounded-lg bg-white/10 p-4 text-center">
            <p className="text-3xl font-bold">{complete}/{steps.length}</p>
            <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-white/60">Ready signals</p>
          </div>
        </div>
        <div
          className="mt-6 h-2 overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-label="Launch readiness progress"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={complete}
          aria-valuetext={`${complete} of ${steps.length} readiness signals complete`}
        >
          <div className="h-full rounded-full bg-[#D4922A] transition-all" style={{ width: `${(complete / steps.length) * 100}%` }} />
        </div>
        {nextStep && onNavigate && (
          <div className="mt-5 flex flex-col gap-3 rounded-lg bg-white/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-white/85">
              <span className="font-semibold text-white">Next step: {nextStep.label}.</span>{" "}
              {nextStep.detail}
            </p>
            <Button type="button" onClick={() => onNavigate(nextStep.panel)} className="shrink-0 gap-1.5 bg-[#D4922A] text-[#221205] hover:bg-[#7a5210] hover:text-white">
              {nextStep.action} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}
      </header>

      <section className="grid gap-4 md:grid-cols-2" aria-label="Readiness checklist">
        {steps.map(step => (
          <article key={step.id} className={`rounded-lg border p-5 ${step.configured ? "border-emerald-100 bg-emerald-50/45" : "border-[color-mix(in oklab, var(--foreground) 10%, transparent)] bg-white"}`}>
            <div className="flex gap-4">
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${step.configured ? "bg-emerald-100 text-emerald-700" : "bg-amber-50 text-amber-ink"}`}>
                <step.icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-bold text-[var(--foreground)]">{step.label}</h2>
                  {step.configured
                    ? <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Ready</span>
                    : <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700"><CircleAlert className="h-4 w-4" aria-hidden="true" /> Needs setup</span>}
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{step.detail}</p>
                <Button type="button" variant="outline" onClick={() => onNavigate?.(step.panel)} className="mt-4 h-10 border-[color-mix(in oklab, var(--foreground) 14%, transparent)] text-[var(--foreground)]">
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{step.action}<span className="sr-only"> for {step.label}</span>
                </Button>
              </div>
            </div>
          </article>
        ))}
      </section>

      {preflightLoading ? <section className="h-64 animate-pulse rounded-lg bg-slate-100" aria-hidden="true" /> : preflightError ? (
        <section className="rounded-lg border border-rose-200 bg-rose-50/60 p-5" role="alert">
          <p className="font-semibold text-rose-800">Could not load the client experience preflight.</p>
          <p className="mt-1 text-sm text-rose-700">The checklist above still works. Try the preflight again.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetchPreflight()} className="mt-3 border-rose-300 bg-white text-rose-800 hover:bg-rose-100">
            <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden="true" />Try again
          </Button>
        </section>
      ) : preflight ? (
        <section className="rounded-lg border border-[#1C2333]/10 bg-white p-5" aria-labelledby="preflight-heading">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-amber-ink">Client experience preflight</p>
              <h2 id="preflight-heading" className="mt-1 text-xl font-bold text-[var(--foreground)]">Review the journey before your client sees it</h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">A private, read-only check of identity, booking, portal, payments, email, and automation readiness. It never opens client records or triggers an action.</p>
            </div>
            <div className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${preflight.overallState === "ready" ? "bg-emerald-50 text-emerald-700" : preflight.overallState === "attention" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {preflight.overallState === "ready" ? "Ready to share" : preflight.overallState === "attention" ? "Review recommended" : "Action required"}
            </div>
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {preflight.checks.map(check => (
              <article key={check.id} className="rounded-xl border border-[color-mix(in oklab, var(--foreground) 8%, transparent)] p-4">
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${check.state === "ready" ? "bg-emerald-50 text-emerald-700" : check.state === "attention" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>
                    {check.state === "ready" ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <CircleAlert className="h-4 w-4" aria-hidden="true" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[var(--foreground)]">{check.label}<span className="sr-only"> — {check.state === "ready" ? "ready" : check.state === "attention" ? "needs review" : "needs action"}</span></h3>
                    <p className="mt-1 text-xs leading-relaxed text-[color-mix(in oklab, var(--foreground) 62%, transparent)]">{check.detail}</p>
                    <p className="mt-2 text-xs font-semibold text-[var(--brand-amber-ink)]">Next: {check.nextAction}</p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section className="rounded-lg border border-[#D4922A]/25 bg-[color-mix(in_oklab,var(--primary)_12%,var(--background))] p-5">
        <div className="flex gap-3">
          <Rocket className="mt-0.5 h-5 w-5 shrink-0 text-amber-ink" aria-hidden="true" />
          <div>
            <h2 className="font-bold text-[var(--foreground)]">Before you announce the product</h2>
            <p className="mt-1 text-sm leading-relaxed text-[color-mix(in oklab, var(--foreground) 65%, transparent)]">Complete a real booking, client-portal, invoice, payment, and password-reset journey with a test client. Configure SMTP before relying on automated email notifications, then refresh this checklist to confirm the sending setup.</p>
            <Button type="button" variant="outline" onClick={() => { void refetch(); if (preflightError) void refetchPreflight(); }} disabled={isFetching} className="mt-4 border-[#D4922A]/35 text-[var(--brand-amber-ink)]">
              {isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />}
              {isFetching ? "Refreshing…" : "Refresh readiness"}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
