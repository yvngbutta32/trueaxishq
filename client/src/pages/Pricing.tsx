import { TRUEAXIS_LOGO_URL } from "@shared/const";
/* TrueAxis HQ — Pricing Page
 * Design: "Dark Amber Retro-Modern" — Charcoal #161B22, Amber #D4922A, Cream #F5F0E8
 */

import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { CheckCircle, Zap, ArrowLeft, Star, Shield, Sparkles, Brain, X } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useAuth } from "@/_core/hooks/useAuth";

// Single source of truth: shared/plans.ts (also drives Stripe billing) —
// the public page and what we charge can never drift apart.
import { PLANS as PLAN_SOURCE } from "@shared/plans";

const planPresentation: Record<string, { accentColor: string; cta: string; notIncluded: string[] }> = {
  Starter: { accentColor: "color-mix(in oklab, var(--foreground) 30%, transparent)", cta: "Create Account", notIncluded: ["Client Pulse AI™", "Unlimited follow-ups", "Priority support"] },
  Pro: { accentColor: "var(--color-amber-ink)", cta: "Create Account", notIncluded: [] },
  Agency: { accentColor: "var(--brand-teal)", cta: "Contact Sales", notIncluded: [] },
};

const plans = Object.values(PLAN_SOURCE).map((p) => ({
  name: p.name,
  price: { monthly: p.monthlyPrice / 100, annual: Math.round(p.annualPrice / 100) },
  description: p.description,
  features: p.features,
  popular: p.highlighted,
  ...planPresentation[p.name],
}));

const faqs = [
  { q: "How do I get started?", a: "Create an account with an invitation code to explore the workspace. Package availability and billing configuration are confirmed during onboarding." },
  { q: "Can I manage billing later?", a: "Billing controls appear in your workspace when payment configuration is active." },
  { q: "Which payment methods are available?", a: "Available methods are shown at checkout when payment configuration is active." },
  { q: "Where can I ask billing questions?", a: "Use the contact form and include your billing question and account details." },
  { q: "What happens to my data?", a: "Use the workspace export tools for the information available to your account. Contact support for account-specific requests." },
  { q: "What is Client Pulse AI™?", a: "Client Pulse summarizes configured relationship signals into an owner-facing score and suggested follow-up actions. You remain responsible for reviewing every business decision and message." },
];

const comparisonRows = [
  { feature: "Active Clients", starter: "20", pro: "Unlimited", agency: "Unlimited" },
  { feature: "Booking Pages", starter: "1", pro: "Custom branded", agency: "White-label" },
  { feature: "AI Follow-Ups", starter: "5/month", pro: "Unlimited", agency: "Unlimited" },
  { feature: "Invoicing", starter: "✓", pro: "✓ + reminders", agency: "✓ + reminders" },
  { feature: "Analytics", starter: "Basic", pro: "Full + insights", agency: "Full + insights" },
  { feature: "Client Pulse AI™", starter: "—", pro: "✓", agency: "✓" },
  { feature: "API Access", starter: "—", pro: "✓", agency: "✓" },
  { feature: "Sub-accounts", starter: "—", pro: "—", agency: "Up to 10" },
  { feature: "White-label", starter: "—", pro: "—", agency: "✓" },
  { feature: "Support", starter: "Email", pro: "Priority", agency: "Dedicated SLA" },
];

export default function Pricing() {
  const [, navigate] = useLocation();
  const [annual, setAnnual] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const { isAuthenticated } = useAuth();
  useEffect(() => { document.title = "Pricing — TrueAxis HQ"; }, []);

  return (
    <div style={{ background: "var(--background)", minHeight: "100vh", color: "var(--foreground)" }}>
      {/* Nav */}
      <nav
        className="sticky top-0 z-50 flex items-center justify-between gap-2 px-3 py-4 sm:px-6"
        style={{ background: "color-mix(in oklab, var(--background) 96%, transparent)", backdropFilter: "blur(12px)", borderBottom: "1px solid color-mix(in oklab, var(--border) 80%, transparent)" }}
        aria-label="Pricing navigation"
      >
        <button
          onClick={() => navigate("/")}
          className="flex items-center gap-2 text-sm font-medium animated-underline"
          style={{ color: "color-mix(in oklab, var(--foreground) 85%, transparent)", background: "color-mix(in oklab, var(--foreground) 5%, transparent)", border: "1px solid color-mix(in oklab, var(--foreground) 12%, transparent)", borderRadius: "0.5rem", padding: "0.35rem 0.75rem", cursor: "pointer", minHeight: "auto", minWidth: "auto" }}
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Back to Home</span>
          <span className="sm:hidden">Home</span>
        </button>
        <ThemeToggle compact className="ml-1" />
        <button onClick={() => navigate("/")} className="shrink-0" style={{ background: "none", border: "none", cursor: "pointer", minHeight: "auto", minWidth: "auto" }} aria-label="Go to homepage">
          <img
            src={TRUEAXIS_LOGO_URL}
            alt="TrueAxis HQ"
            className="h-8 w-auto object-contain"
          />
        </button>
        <button onClick={() => isAuthenticated ? navigate("/dashboard") : navigate("/register")} className="btn-amber shrink-0" style={{ padding: "0.4rem 0.7rem", fontSize: "0.8125rem" }}>
          <span className="hidden sm:inline">Create Account</span>
          <span className="sm:hidden">Sign up</span>
        </button>
      </nav>

      {/* Header */}
      <section className="py-10 sm:py-14 text-center px-4 relative overflow-hidden">
        <div className="absolute inset-0 retro-grid opacity-30 pointer-events-none" />
        <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(ellipse 60% 60% at 50% 40%, rgba(212,146,42,0.07) 0%, transparent 70%)" }} />
        <div className="relative z-10">
          <div className="pill-retro mb-5 inline-flex">
            <Sparkles className="w-3 h-3" />
            Simple, Transparent Pricing
          </div>
          <h1 style={{ fontWeight: 800, fontSize: "clamp(2rem, 4.5vw, 3.25rem)", letterSpacing: "-0.03em", color: "var(--foreground)", lineHeight: 1.1 }}>
            Invest in your business.
            <br />
            <span style={{ color: "var(--color-amber-ink)" }}>Keep operations in one place.</span>
          </h1>
          <p className="mt-4 mb-10 max-w-xl mx-auto" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)", fontSize: "1.0625rem" }}>
            Review package information and create an account to explore the workspace. Package availability and billing configuration are confirmed during onboarding.
          </p>

          {/* Billing toggle */}
          <div className="flex items-center justify-center gap-4" role="group" aria-label="Billing period">
            <span className="text-sm font-medium" style={{ color: !annual ? "var(--foreground)" : "color-mix(in oklab, var(--foreground) 70%, transparent)" }}>Monthly</span>
            <button
              onClick={() => setAnnual(!annual)}
              role="switch"
              aria-checked={annual}
              aria-label="Annual billing"
              className="relative w-12 h-6 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7A5210] focus-visible:ring-offset-2"
              style={{ background: annual ? "#D4922A" : "color-mix(in oklab, var(--foreground) 12%, transparent)", border: "1px solid color-mix(in oklab, var(--foreground) 12%, transparent)" }}
            >
              <div className="absolute top-0.5 w-5 h-5 rounded-full shadow transition-transform" style={{ background: "var(--card)", transform: annual ? "translateX(1.5rem)" : "translateX(0.125rem)" }} />
            </button>
            <span className="text-sm font-medium flex items-center gap-2" style={{ color: annual ? "var(--foreground)" : "color-mix(in oklab, var(--foreground) 70%, transparent)" }}>
              Annual
              <span className="tag tag-amber" style={{ fontSize: "0.65rem" }}>Annual option</span>
            </span>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                const table = document.getElementById("compare-table");
                const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                table?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
              }}
              className="rounded-lg px-3 py-2 text-sm font-semibold underline decoration-[#D4922A]/40 underline-offset-4 hover:decoration-[#D4922A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
              style={{ color: "var(--foreground)" }}
            >
              Compare every feature
            </button>
            <button
              type="button"
              onClick={() => navigate("/compare")}
              className="rounded-lg px-3 py-2 text-sm font-semibold underline decoration-[#D4922A]/40 underline-offset-4 hover:decoration-[#D4922A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
              style={{ color: "var(--color-amber-ink)" }}
            >
              Compare with Jobber, Housecall Pro &amp; ServiceTitan
            </button>
          </div>
        </div>
      </section>

      {/* Pricing clarity banner */}
      <div className="relative z-10 px-4 py-2.5 text-center text-xs font-semibold leading-5" style={{ background: "rgba(212,146,42,0.12)", borderTop: "1px solid rgba(212,146,42,0.20)", borderBottom: "1px solid rgba(212,146,42,0.20)", color: "var(--color-amber-ink)" }}>
        <span className="inline-flex max-w-full flex-wrap items-center justify-center gap-2">
          <Shield className="w-3.5 h-3.5" />
          Review plan capabilities before creating your workspace
        </span>
      </div>

      {/* Plans */}
      <section id="plans" className="pt-12 sm:pt-14 pb-20 px-4 scroll-mt-4" aria-labelledby="pricing-plans-heading">
        <div className="container">
          <h2 id="pricing-plans-heading" className="sr-only">Plan options</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 max-w-5xl mx-auto">
            {plans.map((plan) => (
              <article
                key={plan.name}
                aria-labelledby={`plan-${plan.name.toLowerCase()}`}
                className={`relative rounded-xl p-6 flex flex-col ${plan.popular ? "lg:scale-[1.02]" : ""}`}
                style={{
                  background: plan.popular ? "rgba(212,146,42,0.04)" : "var(--card)",
                  border: plan.popular ? "1px solid rgba(212,146,42,0.30)" : "1px solid color-mix(in oklab, var(--border) 90%, transparent)",
                  boxShadow: plan.popular ? "0 0 40px rgba(212,146,42,0.08)" : "none",
                }}
              >
                <div className="mb-3 flex min-h-7 items-center justify-center">
                  {plan.popular && (
                    <div className="tag tag-amber px-4 py-1 flex items-center gap-1.5" style={{ fontSize: "0.7rem" }}>
                      <Star className="w-3 h-3 fill-current" />
                      Most Popular
                    </div>
                  )}
                </div>

                <div className="mb-5">
                  <div className="w-10 h-10 rounded flex items-center justify-center mb-3" style={{ background: `${plan.accentColor}18`, border: `1px solid ${plan.accentColor}30` }}>
                    {plan.name === "Pro" ? <Brain className="w-5 h-5" style={{ color: plan.accentColor }} /> : <Zap className="w-5 h-5" style={{ color: plan.accentColor }} />}
                  </div>
                  <h3 id={`plan-${plan.name.toLowerCase()}`} style={{ fontWeight: 700, fontSize: "1.25rem", color: "var(--foreground)" }}>{plan.name}</h3>
                  <p className="text-sm mt-1" style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)" }}>{plan.description}</p>
                </div>

                <div className="mb-6" aria-live="polite">
                  <div className="flex items-end gap-1">
                    <span style={{ fontWeight: 800, fontSize: "2.5rem", color: "var(--foreground)", lineHeight: 1 }}>
                      ${annual ? plan.price.annual : plan.price.monthly}
                    </span>
                    <span className="mb-1 text-sm" style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)" }}>/mo</span>
                  </div>
                  <span className="sr-only">per month, billed {annual ? "annually" : "monthly"}</span>
                  {annual && (
                    <p className="text-xs mt-1" style={{ color: "var(--color-amber-ink)" }}>
                      Billed annually — save ${(plan.price.monthly - plan.price.annual) * 12}/yr
                    </p>
                  )}
                </div>

                <button
                  onClick={() => {
                    if (plan.name === "Agency") {
                      navigate("/contact?subject=Agency%20pricing%20request&message=I%27d%20like%20to%20learn%20more%20about%20the%20TrueAxis%20HQ%20Agency%20plan.");
                    } else if (isAuthenticated) {
                      navigate("/dashboard");
                    } else {
                      navigate("/register");
                    }
                  }}
                  className={(plan.popular ? "btn-amber w-full mb-6" : "btn-ghost w-full mb-6") + " min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"}
                  style={{ fontSize: "0.875rem" }}
                >
                  {plan.cta}
                </button>

                <ul className="space-y-2.5 flex-1">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5 text-sm">
                      <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: plan.popular ? "#7A5210" : "#1E6B45" }} />
                      <span style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)" }}>{feature}</span>
                    </li>
                  ))}
                  {plan.notIncluded.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5 text-sm">
                      <X className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)" }} />
                      <span style={{ color: "color-mix(in oklab, var(--foreground) 72%, transparent)", textDecoration: "line-through" }}>{feature}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Feature Comparison Table */}
      <section id="compare-table" className="py-20 scroll-mt-4" style={{ background: "var(--background)", borderTop: "1px solid rgba(212,146,42,0.08)" }} aria-labelledby="compare-heading">
        <div className="container max-w-4xl mx-auto px-4">
          <div className="text-center mb-12">
            <div className="section-label mb-3">Full Comparison</div>
            <h2 id="compare-heading" style={{ fontWeight: 800, fontSize: "clamp(1.6rem, 3vw, 2.25rem)", color: "var(--foreground)", letterSpacing: "-0.025em" }}>
              What's included in each plan
            </h2>
          </div>

          <div className="rounded-xl overflow-hidden" style={{ border: "1px solid rgba(212,146,42,0.10)" }}>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Plan comparison table">
            {/* Header */}
            <div className="grid grid-cols-4 min-w-[480px] px-5 py-3" style={{ background: "var(--muted)", borderBottom: "1px solid rgba(212,146,42,0.10)" }}>
              <div className="text-xs font-bold uppercase tracking-widest" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>Feature</div>
              {["Starter", "Pro", "Agency"].map((p, i) => (
                <div key={p} className="text-center">
                  <span className="text-xs font-bold uppercase tracking-widest" style={{ color: i === 1 ? "#7A5210" : "color-mix(in oklab, var(--foreground) 70%, transparent)" }}>{p}</span>
                </div>
              ))}
            </div>

            {/* Rows */}
            {comparisonRows.map((row, i) => (
              <div
                key={i}
                className="grid grid-cols-4 min-w-[480px] px-5 py-3"
                style={{ background: i % 2 === 0 ? "var(--card)" : "var(--muted)", borderBottom: i < comparisonRows.length - 1 ? "1px solid color-mix(in oklab, var(--border) 60%, transparent)" : "none" }}
              >
                <div className="text-sm" style={{ color: "color-mix(in oklab, var(--foreground) 85%, transparent)" }}>{row.feature}</div>
                {[row.starter, row.pro, row.agency].map((val, j) => (
                  <div key={j} className="text-center text-sm" style={{ color: val === "—" ? "color-mix(in oklab, var(--foreground) 35%, transparent)" : j === 1 ? "#7A5210" : "color-mix(in oklab, var(--foreground) 80%, transparent)" }}>
                    {val === "✓" ? <CheckCircle className="w-4 h-4 mx-auto" style={{ color: j === 1 ? "#7A5210" : "#1E6B45" }} /> : val}
                  </div>
                ))}
              </div>
            ))}
            </div>
          </div>
        </div>
      </section>

      {/* Product assurances */}
      <section className="py-12" style={{ background: "var(--background)", borderTop: "1px solid rgba(212,146,42,0.08)", borderBottom: "1px solid rgba(212,146,42,0.08)" }}>
        <div className="container">
          <div className="flex flex-wrap items-center justify-center gap-8 text-sm">
            {[
              { icon: Shield, text: "Workspace-scoped access controls" },
              { icon: CheckCircle, text: "Public links use scoped tokens" },
              { icon: Star, text: "Evidence-led product guidance" },
              { icon: Zap, text: "Operational health diagnostics" },
            ].map(({ icon: Icon, text }) => (
              <div key={text} className="flex items-center gap-2" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)" }}>
                <Icon className="w-4 h-4" style={{ color: "var(--color-amber-ink)" }} />
                {text}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Billing guidance */}
      <section className="py-12 px-4" style={{ background: "var(--background)" }}>
        <div className="container max-w-2xl mx-auto">
          <div className="flex flex-col sm:flex-row items-center gap-6 p-7 rounded-xl" style={{ background: "rgba(212,146,42,0.05)", border: "1px solid rgba(212,146,42,0.18)" }}>
            <div className="flex-shrink-0 w-16 h-16 rounded-full flex items-center justify-center" style={{ background: "rgba(212,146,42,0.12)", border: "2px solid rgba(212,146,42,0.30)" }}>
              <Shield className="w-8 h-8" style={{ color: "var(--color-amber-ink)" }} />
            </div>
            <div className="text-center sm:text-left">
              <h3 style={{ fontWeight: 700, fontSize: "1.125rem", color: "var(--foreground)" }}>Clear billing guidance</h3>
              <p className="mt-1 text-sm" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)" }}>Billing controls and payment availability are shown in your workspace when payment configuration is active. For account questions, use the contact form.</p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-20 px-4" style={{ background: "var(--background)" }}>
        <div className="container max-w-2xl mx-auto">
          <div className="text-center mb-12">
            <div className="section-label mb-3">FAQ</div>
            <h2 style={{ fontWeight: 800, fontSize: "clamp(1.6rem, 3vw, 2.25rem)", color: "var(--foreground)", letterSpacing: "-0.025em" }}>
              Common questions
            </h2>
          </div>
          <div className="space-y-2">
            {faqs.map((faq, i) => (
              <div key={i} className="rounded-xl overflow-hidden" style={{ border: "1px solid color-mix(in oklab, var(--border) 80%, transparent)" }}>
                <button
                  id={`faq-trigger-${i}`}
                  className="w-full text-left px-5 py-4 flex items-center justify-between gap-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-inset min-h-11"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  aria-expanded={openFaq === i}
                  aria-controls={`faq-panel-${i}`}
                  style={{ background: openFaq === i ? "rgba(212,146,42,0.04)" : "var(--card)", color: "var(--foreground)", border: "none", minHeight: "auto" }}
                >
                  {faq.q}
                  <span className="text-lg transition-transform" style={{ color: "var(--color-amber-ink)", transform: openFaq === i ? "rotate(45deg)" : "none", display: "inline-block" }}>+</span>
                </button>
                {openFaq === i && (
                  <div id={`faq-panel-${i}`} role="region" aria-labelledby={`faq-trigger-${i}`} className="px-5 pb-4 text-sm leading-relaxed" style={{ background: "rgba(212,146,42,0.02)", borderTop: "1px solid rgba(212,146,42,0.08)", color: "color-mix(in oklab, var(--foreground) 80%, transparent)" }}>
                    {faq.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="pt-20 pb-16 page-bottom text-center relative overflow-hidden" style={{ background: "var(--background)" }}>
        <div className="absolute inset-0 retro-grid opacity-25 pointer-events-none" />
        <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(ellipse 50% 70% at 50% 50%, rgba(212,146,42,0.06) 0%, transparent 70%)" }} />
        <div className="container relative z-10">
          <h2 style={{ fontWeight: 800, fontSize: "clamp(1.6rem, 3vw, 2.25rem)", color: "var(--foreground)", letterSpacing: "-0.025em" }}>
            Explore TrueAxis HQ.
          </h2>
          <p className="mt-3 mb-8" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)" }}>Create an account to explore the workflows built for your service business.</p>
          <button onClick={() => navigate(isAuthenticated ? "/dashboard" : "/register")} className="btn-amber" style={{ padding: "0.75rem 2.5rem", fontSize: "1rem" }}>
            Create Account
            <Zap className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
}
