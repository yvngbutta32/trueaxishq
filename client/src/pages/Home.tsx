import { TRUEAXIS_LOGO_URL } from "@shared/const";
/* TrueAxis HQ — Landing Page
 * Design: Dark Navy + Amber — #0D1117 base, #D4922A amber, #F5EFE3 cream
 * Font: Inter (single family, variable)
 * All functions intact: email capture, onboarding modal, smooth scroll, animated counters
 */

import { useState, useEffect, useRef, useLayoutEffect } from "react";
import { useLocation } from "wouter";
import { Reveal } from "@/components/Reveal";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import {
  Zap, Calendar, FileText, Mail, BarChart3, Users,
  ArrowRight, CheckCircle, Star, Menu, X, Sparkles,
  TrendingUp, Brain, Activity, Target, Briefcase, Shield
, Timer, ArrowRightLeft} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";

// ─── Animated Counter ────────────────────────────────────────────────────────
function AnimatedCounter({ end, suffix = "", duration = 2000 }: { end: number; suffix?: string; duration?: number }) {
  const [count, setCount] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  const started = useRef(false);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    // Reduced motion: respect the OS setting and land on the final value immediately.
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setCount(end);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !started.current) {
        started.current = true;
        const startTime = Date.now();
        timer = setInterval(() => {
          const elapsed = Date.now() - startTime;
          const progress = Math.min(elapsed / duration, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          setCount(Math.floor(eased * end));
          if (progress >= 1) { setCount(end); if (timer) clearInterval(timer); }
        }, 16);
      }
    }, { threshold: 0.3 });
    if (ref.current) observer.observe(ref.current);
    return () => { if (timer) clearInterval(timer); observer.disconnect(); };
  }, [end, duration]);

  return <span ref={ref} aria-label={`${end.toLocaleString()}${suffix}`}>{count.toLocaleString()}{suffix}</span>;
}

// ─── Onboarding Modal ─────────────────────────────────────────────────────────
function OnboardingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [, navigate] = useLocation();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({ name: "", email: "", business: "", service: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const firstInputRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const captureLead = trpc.leads.capture.useMutation();

  useEffect(() => {
    if (open) setTimeout(() => firstInputRef.current?.focus(), 50);
  }, [open, step]);

  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => { onCloseRef.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      if (e.key === "Tab" && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll<HTMLElement>(
          'button, input, select, [tabindex]:not([tabindex="-1"])'
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
   
  }, [open]);

  if (!open) return null;

  const validate = () => {
    const errs: Record<string, string> = {};
    if (step === 0) {
      if (!form.name.trim()) errs.name = "Name is required";
      if (!form.email.trim()) errs.email = "Email is required";
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errs.email = "Enter a valid email";
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const steps = [
    {
      title: "Welcome to TrueAxis HQ",
      subtitle: "Your business command center. Set up in 60 seconds.",
      content: (
        <div className="space-y-4">
          <div>
            <label htmlFor="ob-name" className="block text-xs font-bold uppercase tracking-widest mb-2" style={{ color: "var(--color-amber-ink)" }}>
              Your Name <span aria-hidden="true">*</span>
            </label>
            <input
              id="ob-name"
              ref={firstInputRef}
              value={form.name}
              onChange={e => { setForm(p => ({ ...p, name: e.target.value })); setErrors(p => ({ ...p, name: "" })); }}
              placeholder="Alex Johnson"
              autoComplete="name"
              aria-required="true"
              aria-invalid={!!errors.name}
              className="form-input"
              style={errors.name ? { borderColor: "#C0392B" } : {}}
            />
            {errors.name && <p role="alert" className="text-xs mt-1" style={{ color: "#C0392B" }}>{errors.name}</p>}
          </div>
          <div>
            <label htmlFor="ob-email" className="block text-xs font-bold uppercase tracking-widest mb-2" style={{ color: "var(--color-amber-ink)" }}>
              Email Address <span aria-hidden="true">*</span>
            </label>
            <input
              id="ob-email"
              type="email"
              value={form.email}
              onChange={e => { setForm(p => ({ ...p, email: e.target.value })); setErrors(p => ({ ...p, email: "" })); }}
              placeholder="alex@yourcompany.com"
              autoComplete="email"
              aria-required="true"
              aria-invalid={!!errors.email}
              className="form-input"
              style={errors.email ? { borderColor: "#C0392B" } : {}}
            />
            {errors.email && <p role="alert" className="text-xs mt-1" style={{ color: "#C0392B" }}>{errors.email}</p>}
          </div>
        </div>
      ),
    },
    {
      title: "About Your Business",
      subtitle: "Help us personalize your experience.",
      content: (
        <div className="space-y-4">
          <div>
            <label htmlFor="ob-business" className="block text-xs font-bold uppercase tracking-widest mb-2" style={{ color: "var(--color-amber-ink)" }}>
              Business Name
            </label>
            <input
              id="ob-business"
              ref={firstInputRef}
              value={form.business}
              onChange={e => setForm(p => ({ ...p, business: e.target.value }))}
              placeholder="Your Studio / Practice Name"
              autoComplete="organization"
              className="form-input"
            />
          </div>
          <div>
            <label htmlFor="ob-service" className="block text-xs font-bold uppercase tracking-widest mb-2" style={{ color: "var(--color-amber-ink)" }}>
              What do you do?
            </label>
            <select
              id="ob-service"
              value={form.service}
              onChange={e => setForm(p => ({ ...p, service: e.target.value }))}
              className="form-input"
            >
              <option value="">Select your field</option>
              <option>Life / Business Coach</option>
              <option>Consultant</option>
              <option>Designer / Creative</option>
              <option>Developer / Engineer</option>
              <option>Fitness / Wellness</option>
              <option>Legal / Financial</option>
              <option>Photographer / Videographer</option>
              <option>Other</option>
            </select>
          </div>
        </div>
      ),
    },
    {
      title: "You're All Set",
      subtitle: "Your TrueAxis HQ command center is ready.",
      content: (
        <div className="text-center py-4 space-y-5">
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto" style={{ background: "rgba(212,146,42,0.12)", border: "1px solid rgba(212,146,42,0.25)" }}>
            <CheckCircle className="w-8 h-8" style={{ color: "var(--color-amber-ink)" }} />
          </div>
          <div>
            <p className="font-bold text-lg" style={{ color: "var(--foreground)" }}>
              Welcome{form.name ? `, ${form.name.split(" ")[0]}` : ""}!
            </p>
            <p className="text-sm mt-1" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)" }}>
              Create a workspace to explore your core business tools
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {["Client CRM", "AI Scheduling", "Smart Invoices", "Client Pulse AI"].map(f => (
              <div key={f} className="rounded p-2 text-center flex items-center justify-center gap-1.5" style={{ background: "rgba(212,146,42,0.07)", border: "1px solid rgba(212,146,42,0.15)", color: "var(--color-amber-ink)" }}>
                <CheckCircle className="w-3 h-3" />
                {f}
              </div>
            ))}
          </div>
        </div>
      ),
    },
  ];

  const current = steps[step];

  const handleNext = async () => {
    if (!validate()) return;
    if (step === 1 && form.email) {
      try { await captureLead.mutateAsync({ email: form.email, name: form.name, source: "onboarding-modal" }); }
      catch { /* silent */ }
    }
    if (step < steps.length - 1) {
      setStep(s => s + 1);
    } else {
      onClose();
      // Redirect to register so users can create an account; they'll land on dashboard after auth
      navigate("/register");
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="ob-title">
      <div className="absolute inset-0" style={{ background: "rgba(0,0,0,0.80)", backdropFilter: "blur(8px)" }} onClick={onClose} aria-hidden="true" />
      <div ref={modalRef} className="relative w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl" style={{ background: "var(--background)", border: "1px solid rgba(212,146,42,0.20)", boxShadow: "0 32px 80px rgba(0,0,0,0.60)" }}>
        {/* Top accent line */}
        <div className="h-0.5 w-full" style={{ background: "linear-gradient(90deg, transparent, #D4922A, transparent)" }} />

        {/* Header */}
        <div className="flex items-start justify-between p-6 pb-0">
          <div>
            <div className="section-label mb-2">Step {step + 1} of {steps.length}</div>
            <h2 id="ob-title" style={{ color: "var(--foreground)", fontSize: "1.25rem", fontWeight: 700 }}>
              {current.title}
            </h2>
            <p className="text-sm mt-1" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)" }}>{current.subtitle}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded" style={{ color: "color-mix(in oklab, var(--foreground) 35%, transparent)", background: "none", border: "none", minHeight: "auto", minWidth: "auto" }} aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Progress */}
        <div className="px-6 pt-4">
          <div className="h-1 rounded-full" style={{ background: "color-mix(in oklab, var(--foreground) 6%, transparent)" }}>
            <div className="h-1 rounded-full transition-all duration-500" style={{ width: `${((step + 1) / steps.length) * 100}%`, background: "linear-gradient(90deg, #D4922A, #e1c07e)" }} />
          </div>
        </div>

        {/* Body */}
        <div className="p-6">{current.content}</div>

        {/* Footer */}
        <div className="px-6 pb-6 flex gap-3">
          {step > 0 && (
            <button onClick={() => setStep(s => s - 1)} className="btn-ghost flex-1" style={{ fontSize: "0.875rem" }}>
              Back
            </button>
          )}
          <button onClick={handleNext} className="btn-amber flex-1" style={{ fontSize: "0.875rem" }} disabled={captureLead.isPending}>
            {step < steps.length - 1 ? "Continue" : "Enter Dashboard"}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Nav ──────────────────────────────────────────────────────────────────────
function scrollToId(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  const reduceMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
}

function Nav({ onCTA }: { onCTA: () => void }) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [, navigate] = useLocation();

  useEffect(() => {
    const handler = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", handler, { passive: true });
    return () => window.removeEventListener("scroll", handler);
  }, []);

  const links = [
    { label: "Features", href: "#features" },
    { label: "How It Works", href: "#how-it-works" },
    { label: "Pricing", href: "/pricing" },
    { label: "About", href: "/about" },
  ];

  const handleLink = (href: string) => {
    setMobileOpen(false);
    if (href.startsWith("#")) {
      scrollToId(href.slice(1));
    } else {
      navigate(href);
    }
  };

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMobileOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  return (
    <nav
      className="fixed top-0 left-0 right-0 z-50 transition-all duration-300"
      style={{
        background: scrolled ? "rgba(27,45,79,0.96)" : "transparent",
        backdropFilter: scrolled ? "saturate(180%) blur(20px)" : "none",
        WebkitBackdropFilter: scrolled ? "saturate(180%) blur(20px)" : "none",
        borderBottom: scrolled ? "1px solid rgba(212,146,42,0.14)" : "1px solid transparent",
        boxShadow: scrolled ? "0 1px 0 rgba(212,146,42,0.06)" : "none",
      }}
      aria-label="Main navigation"
    >
      <div className="container">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="flex items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
            aria-label="TrueAxis HQ — home"
            style={{ background: "none", border: "none", minHeight: "auto", minWidth: "auto" }}
          >
            <img
              src={TRUEAXIS_LOGO_URL}
              alt="TrueAxis HQ"
              className="h-9 w-auto object-contain"
            />
          </button>

          {/* Desktop links */}
          <div className="hidden md:flex items-center gap-6">
            {links.map(l => (
              <button
                type="button"
                key={l.label}
                onClick={() => handleLink(l.href)}
                className="animated-underline text-sm font-medium rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
                style={{ color: scrolled ? "rgba(255,255,255,0.80)" : "color-mix(in oklab, var(--foreground) 65%, transparent)", background: "none", border: "none", minHeight: "auto", minWidth: "auto", padding: "0.625rem 0.25rem" }}
              >
                {l.label}
              </button>
            ))}
          </div>

          {/* Desktop CTA */}
          <div className="hidden md:flex items-center gap-3">
            <ThemeToggle />
            <button
              onClick={() => navigate("/login")}
              className="text-sm font-medium"
              style={{ color: "color-mix(in oklab, var(--foreground) 50%, transparent)", background: "none", border: "none", minHeight: "auto", minWidth: "auto", padding: "0.625rem 0.25rem" }}
            >
              Sign In
            </button>
            <button onClick={onCTA} className="btn-amber" style={{ padding: "0.5rem 1.25rem", fontSize: "0.875rem" }}>
              Get Started
            </button>
          </div>

          {/* Mobile toggle */}
          <button
            type="button"
            className="md:hidden p-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
            onClick={() => setMobileOpen(o => !o)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-menu"
            style={{ color: "var(--foreground)", background: "none", border: "none" }}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile menu — animated slide-down */}
      <div
        id="mobile-nav-menu"
        style={{
          background: "rgba(247,246,243,0.98)",
          borderTop: mobileOpen ? "1px solid rgba(212,146,42,0.12)" : "none",
          maxHeight: mobileOpen ? "400px" : "0",
          overflow: "hidden",
          transition: "max-height 0.28s cubic-bezier(0.4,0,0.2,1), border-top 0.28s ease",
        }}
        aria-hidden={!mobileOpen}
      >
        <div className="container py-4 flex flex-col gap-1">
          {links.map(l => (
            <button
              type="button"
              key={l.label}
              onClick={() => handleLink(l.href)}
              className="text-left py-3 px-2 text-sm font-medium rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-inset"
              style={{ color: "color-mix(in oklab, var(--foreground) 70%, transparent)", background: "none", border: "none", minHeight: "auto" }}
            >
              {l.label}
            </button>
          ))}
          <div className="pt-3 flex flex-col gap-2" style={{ borderTop: "1px solid rgba(212,146,42,0.10)" }}>
            <button onClick={() => { setMobileOpen(false); navigate("/login"); }} className="btn-ghost w-full" style={{ fontSize: "0.875rem" }}>
              Sign In
            </button>
            <button onClick={() => { setMobileOpen(false); onCTA(); }} className="btn-amber w-full" style={{ fontSize: "0.875rem" }}>
              Get Started
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
}

// ─── Hero ─────────────────────────────────────────────────────────────────────
function Hero({ onCTA }: { onCTA: () => void }) {
  const [, navigate] = useLocation();

  // The three honest claims, presented as ledger rows — ruled lines and mono
  // numerals instead of the icon-bubble card stack every template ships.
  const ledgerRows = [
    {
      icon: Sparkles,
      title: "Keep the whole client story together",
      detail: "Clients · Jobs · Proof · Billing · Follow-ups",
      accent: "#175537",
    },
    {
      icon: Timer,
      title: "Get moving in your first hour",
      detail: "A short checklist takes you from signup to your first invoice — no consultants or long setup project required.",
      accent: "#8a5e10",
    },
    {
      icon: ArrowRightLeft,
      title: "Bringing your work over from another tool?",
      detail: "Import your client list and price book from a CSV, review the preview, and choose what to save. No password for your old system.",
      accent: "#8a5e10",
    },
  ];

  return (
    <section className="trueaxis-hero relative min-h-[min(100dvh,980px)] flex items-center overflow-hidden" style={{ paddingTop: "4rem" }} aria-labelledby="hero-heading">
      {/* Ruled-paper ground — the page reads as a ledger, not a gradient poster */}
      <div className="absolute inset-0 pointer-events-none" style={{ background: "repeating-linear-gradient(to bottom, transparent 0 31px, color-mix(in oklab, var(--foreground) 4.5%, transparent) 31px 32px)" }} />
      {/* Bottom fade */}
      <div className="absolute bottom-0 left-0 right-0 h-40 pointer-events-none" style={{ background: "linear-gradient(to bottom, transparent, var(--background))" }} />

      <div className="container relative z-10">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-14 items-center py-12 sm:py-16 lg:py-20">
          {/* Left — copy, seven of twelve columns */}
          <div className="lg:col-span-7">
            <div className="flex items-center gap-4 mb-8">
              <span className="h-px w-10" style={{ background: "color-mix(in oklab, var(--foreground) 30%, transparent)" }} />
              <span className="ledger-label flex items-center gap-2">
                <Sparkles className="w-3 h-3" style={{ color: "var(--color-amber-ink)" }} />
                A clearer way to run your service business
              </span>
            </div>

            <h1
              id="hero-heading"
              className="display-type mb-6"
              style={{
                fontWeight: 700,
                fontSize: "clamp(2.6rem, 5.4vw, 4.125rem)",
                lineHeight: 1.04,
                letterSpacing: "-0.02em",
                color: "var(--foreground)",
              }}
            >
              Make every client
              <span className="block" style={{ color: "var(--brand-teal-dark)" }}>next step visible.</span>
            </h1>

            <p className="mb-8 max-w-lg" style={{ fontSize: "1.125rem", color: "var(--foreground-soft)", lineHeight: 1.7 }}>
              Keep new requests, bookings, jobs, invoices, and follow-ups together—so you spend less time hunting for updates.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 mb-10">
              <button type="button" onClick={onCTA} className="btn-amber focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2">
                Build your workspace
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => scrollToId("how-it-works")}
                className="btn-ghost focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
              >
                See the workflow
              </button>
            </div>

            {/* Ledger rows — the honest claims, ruled like an account book */}
            <div className="border-t mb-8" style={{ borderColor: "color-mix(in oklab, var(--foreground) 14%, transparent)" }}>
              {ledgerRows.map((row, i) => (
                <div
                  key={row.title}
                  className="flex items-start gap-4 py-3.5 border-b"
                  style={{ borderColor: "color-mix(in oklab, var(--foreground) 14%, transparent)" }}
                >
                  <span className="ledger-num text-xs pt-0.5 w-6 flex-shrink-0" style={{ color: "var(--color-amber-ink)" }}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold" style={{ color: "var(--foreground)" }}>{row.title}</p>
                    <p className="text-[10px] mt-0.5" style={{ color: "var(--foreground-soft)", lineHeight: 1.55 }}>{row.detail}</p>
                  </div>
                  <row.icon className="w-4 h-4 mt-0.5 flex-shrink-0" style={{ color: row.accent }} aria-hidden="true" />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs" style={{ color: "var(--foreground-soft)" }}>
              {["You stay in control", "Private client access", "Ready for the workday"].map(t => (
                <span key={t} className="flex items-center gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5" style={{ color: "var(--brand-teal-dark)" }} />
                  {t}
                </span>
              ))}
            </div>
          </div>

          {/* Right — workspace preview, five of twelve columns */}
          <div className="relative mt-2 lg:mt-0 lg:col-span-5">
            <div className="relative rounded-lg overflow-hidden" style={{ background: "var(--background)", border: "1px solid color-mix(in oklab, var(--foreground) 16%, transparent)" }}>
              {/* Window bar — mono label, drafting corner ticks */}
              <div className="flex items-center gap-2 px-4 py-3" style={{ background: "var(--muted)", borderBottom: "1px solid color-mix(in oklab, var(--foreground) 10%, transparent)" }}>
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: "#C0392B" }} />
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: "#D4922A" }} />
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: "#1E6B45" }} />
                <span className="ml-3 text-xs font-mono" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>TrueAxis HQ — Example workspace</span>
              </div>


              <div className="p-4 space-y-3">
                {/* Revenue sparkline + stats row */}
                <div className="rounded-lg p-3" style={{ background: "var(--muted)", border: "1px solid rgba(212,146,42,0.10)" }}>
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <div className="text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>Revenue overview</div>
                      <div className="font-bold text-base" style={{ color: "var(--foreground)", letterSpacing: "-0.02em" }}>Your data</div>
                    </div>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded" style={{ background: "rgba(30,107,69,0.15)", color: "var(--brand-teal)" }}>Workspace preview</span>
                  </div>
                  {/* SVG sparkline */}
                  <svg viewBox="0 0 160 36" className="w-full" style={{ height: 36 }} aria-hidden="true">
                    <defs>
                      <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#D4922A" stopOpacity="0.25" />
                        <stop offset="100%" stopColor="#D4922A" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path d="M0 28 L20 24 L40 26 L60 18 L80 20 L100 12 L120 14 L140 8 L160 4" fill="none" stroke="#D4922A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M0 28 L20 24 L40 26 L60 18 L80 20 L100 12 L120 14 L140 8 L160 4 L160 36 L0 36 Z" fill="url(#spark-fill)" />
                  </svg>
                </div>

                {/* Stats row */}
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: "Clients", value: "—", change: "Your list" },
                    { label: "Invoiced", value: "—", change: "Your cash" },
                    { label: "Pulse", value: "—", change: "Your signals" },
                  ].map(s => (
                    <div key={s.label} className="rounded-lg p-2.5" style={{ background: "var(--muted)", border: "1px solid rgba(212,146,42,0.08)" }}>
                      <div className="text-[10px] mb-0.5" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>{s.label}</div>
                      <div className="font-bold text-sm" style={{ color: "var(--foreground)" }}>{s.value}</div>
                      <div className="text-[10px] mt-0.5" style={{ color: "var(--color-amber-ink)" }}>{s.change}</div>
                    </div>
                  ))}
                </div>

                {/* Upcoming booking */}
                <div className="rounded-lg p-3 flex items-center gap-3" style={{ background: "var(--muted)", border: "1px solid rgba(212,146,42,0.10)" }}>
                  <div className="w-8 h-8 rounded flex items-center justify-center flex-shrink-0" style={{ background: "rgba(27,45,79,0.60)", border: "1px solid rgba(212,146,42,0.18)" }}>
                    <Calendar className="w-4 h-4" style={{ color: "var(--color-amber-ink)" }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold" style={{ color: "var(--foreground)" }}>Upcoming appointment</div>
                    <div className="text-[10px] mt-0.5" style={{ color: "color-mix(in oklab, var(--foreground) 50%, transparent)" }}>Client-selected time · calendar-ready</div>
                  </div>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: "rgba(30,107,69,0.15)", color: "var(--brand-teal)" }}>Confirmed</span>
                </div>

                {/* Recent invoice */}
                <div className="rounded-lg p-3 flex items-center gap-3" style={{ background: "var(--muted)", border: "1px solid rgba(212,146,42,0.10)" }}>
                  <div className="w-8 h-8 rounded flex items-center justify-center flex-shrink-0" style={{ background: "rgba(27,45,79,0.60)", border: "1px solid rgba(212,146,42,0.18)" }}>
                    <FileText className="w-4 h-4" style={{ color: "var(--color-amber-ink)" }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold" style={{ color: "var(--foreground)" }}>Invoice status</div>
                    <div className="text-[10px] mt-0.5" style={{ color: "color-mix(in oklab, var(--foreground) 50%, transparent)" }}>Track balances, due dates, and payments</div>
                  </div>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: "rgba(212,146,42,0.12)", color: "var(--color-amber-ink)" }}>Pending</span>
                </div>

                {/* AI suggestion */}
                <div className="rounded-lg p-3 flex items-start gap-2.5" style={{ background: "rgba(212,146,42,0.05)", border: "1px solid rgba(212,146,42,0.14)" }}>
                  <Brain className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" style={{ color: "var(--color-amber-ink)" }} />
                  <div>
                    <div className="text-[10px] font-bold mb-0.5" style={{ color: "var(--color-amber-ink)" }}>Suggested next step</div>
                    <div className="text-[10px]" style={{ color: "color-mix(in oklab, var(--foreground) 50%, transparent)" }}>Review recent activity and draft a thoughtful client follow-up.</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Ticker Bar ───────────────────────────────────────────────────────────────
function TickerBar() {
  const items = [
    "AI-Powered CRM", "Client Pulse", "Smart Invoices", "Smart Follow-Ups",
    "Workspace Analytics", "Client Portal", "Secure Job Photos", "Proposal Signing",
    "Time Tracking", "Expense Tracking", "Booking Automation", "Business Insights",
  ];
  const doubled = [...items, ...items];

  return (
    <div
      className="relative overflow-hidden py-3"
      style={{ background: "rgba(212,146,42,0.05)", borderTop: "1px solid rgba(212,146,42,0.10)", borderBottom: "1px solid rgba(212,146,42,0.10)" }}
      aria-hidden="true"
    >
      <div className="marquee-track">
        {doubled.map((item, i) => (
          <span key={i} className="flex items-center gap-3 px-6 whitespace-nowrap text-xs font-bold uppercase tracking-widest" style={{ color: "var(--color-amber-ink)" }}>
            <span style={{ color: "var(--color-amber-ink)" }}>◆</span>
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Stats Bar ────────────────────────────────────────────────────────────────
function StatsBar() {
  const stats = [
    { label: "Client intake", value: "Forms", detail: "capture & qualify" },
    { label: "Appointments", value: "Booking", detail: "schedule & reschedule" },
    { label: "Billing", value: "Invoices", detail: "send & track" },
    { label: "Job progress", value: "Proof", detail: "updates & photos" },
  ];

  return (
    <section className="py-12" style={{ background: "var(--background)" }}>
      <div className="container">
        <Reveal cascade>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px rounded-xl overflow-hidden" style={{ background: "rgba(212,146,42,0.08)" }}>
          {stats.map((s, i) => (
            <div key={i} className="flex flex-col items-center justify-center py-10 px-6 text-center" style={{ background: "var(--background)" }}>
              <div className="stat-number text-xl md:text-2xl mb-2">{s.value}</div>
              <div className="text-xs uppercase tracking-widest font-semibold" style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)" }}>
                {s.label}
              </div>
              <div className="mt-1 text-[10px]" style={{ color: "color-mix(in oklab, var(--foreground) 45%, transparent)" }}>{s.detail}</div>
            </div>
          ))}
        </div>
        </Reveal>
      </div>
    </section>
  );
}

// ─── Features ─────────────────────────────────────────────────────────────────
function FeaturesSection() {
  const features = [
    { icon: Users, title: "Client CRM", description: "Keep notes, history, revenue, and custom tags with each client so you always know what is going on.", tag: "Core", highlight: false },
    { icon: Calendar, title: "Smart Scheduling", description: "Give clients a booking link, manage your calendar, and keep appointments from getting lost in back-and-forth messages.", tag: "Core", highlight: false },
    { icon: FileText, title: "Invoicing", description: "Create, send, and track invoices. Mark paid, export PDFs, and review overdue status.", tag: "Core", highlight: false },
    { icon: Mail, title: "AI Follow-Ups", description: "Get a thoughtful follow-up draft based on the client’s history. Review it, edit it, and send it when it feels right.", tag: "AI", highlight: false },
    { icon: BarChart3, title: "Workspace Analytics", description: "Review MRR, ARR, booking trends, and revenue forecasts from the data recorded in your workspace.", tag: "Core", highlight: false },
    { icon: Brain, title: "Client Pulse", description: "A quick view of which clients may need a little attention, with the reasons kept visible for your review.", tag: "AI", highlight: true },
  ];

  return (
    <section id="features" className="py-16" style={{ background: "var(--background)" }}>
      <div className="container">
        <Reveal>
        <div className="text-center mb-10">
          <div className="section-label mb-3">Platform Features</div>
          <h2 style={{ fontWeight: 800, fontSize: "clamp(1.8rem, 3.5vw, 2.75rem)", color: "var(--foreground)", letterSpacing: "-0.025em" }}>
            Stop juggling five different tools.
          </h2>
          <p className="mt-4 max-w-xl mx-auto" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)", fontSize: "1.0625rem" }}>
            Bring scheduling, invoicing, client records, and follow-ups into one workspace—then keep the tools you still need.
          </p>
        </div>
        </Reveal>

        <Reveal cascade>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {features.map((f, i) => (
            <div
              key={i}
              className={`retro-card card-lift p-6 ${f.highlight ? "glow-amber-sm" : ""}`}
              style={f.highlight ? { borderColor: "rgba(212,146,42,0.28)", background: "rgba(212,146,42,0.03)" } : {}}
            >
              <div className="flex items-start justify-between mb-4">
                <div className="w-10 h-10 rounded flex items-center justify-center" style={{ background: f.highlight ? "rgba(212,146,42,0.12)" : "color-mix(in oklab, var(--foreground) 5%, transparent)", border: `1px solid ${f.highlight ? "rgba(212,146,42,0.22)" : "color-mix(in oklab, var(--foreground) 8%, transparent)"}` }}>
                  <f.icon className="w-5 h-5" style={{ color: f.highlight ? "#D4922A" : "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }} />
                </div>
                <span
                  className="tag"
                  style={
                    f.tag === "Exclusive"
                      ? { background: "rgba(212,146,42,0.12)", color: "var(--color-amber-ink)", border: "1px solid rgba(212,146,42,0.25)" }
                      : f.tag === "AI"
                      ? { background: "rgba(30,107,69,0.12)", color: "var(--brand-teal)", border: "1px solid rgba(30,107,69,0.25)" }
                      : { background: "color-mix(in oklab, var(--foreground) 5%, transparent)", color: "color-mix(in oklab, var(--foreground) 65%, transparent)", border: "1px solid color-mix(in oklab, var(--foreground) 10%, transparent)" }
                  }
                >
                  {f.tag}
                </span>
              </div>
              <div className="ledger-label mb-2" aria-hidden="true">{String(i + 1).padStart(2, "0")}</div>
              <h3 className="font-bold mb-2" style={{ color: "var(--foreground)", fontSize: "1.0625rem" }}>
                {f.title}
              </h3>
              <p className="text-sm leading-relaxed" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)" }}>
                {f.description}
              </p>
            </div>
          ))}
        </div>
        </Reveal>
      </div>
    </section>
  );
}

// ─── How It Works / Product Demo ─────────────────────────────────────────────
function HowItWorksSection() {
  const TAB_COUNT = 4;
  const [activeTab, setActiveTab] = useState(0);
  const [progress, setProgress] = useState(0);
  const INTERVAL = 4000;

  useEffect(() => {
    setProgress(0);
    const start = Date.now();
    const raf = requestAnimationFrame(function tick() {
      const elapsed = Date.now() - start;
      const pct = Math.min((elapsed / INTERVAL) * 100, 100);
      setProgress(pct);
      if (pct < 100) requestAnimationFrame(tick);
    });
    const timer = setTimeout(() => {
      setActiveTab(t => (t + 1) % TAB_COUNT);
    }, INTERVAL);
    return () => { clearTimeout(timer); cancelAnimationFrame(raf); };
  }, [activeTab]);

  const tabs = [
    {
      icon: Calendar,
      label: "Smart Booking",
      heading: "Clients book themselves.",
      body: "Share your booking link. Clients pick a service, choose a time, and confirm — no back-and-forth emails, no scheduling tools to manage.",
      panel: (
        <div className="space-y-3">
          <div className="rounded-lg p-3" style={{ background: "var(--muted)", border: "1px solid rgba(212,146,42,0.12)" }}>
            <div className="text-[10px] font-semibold uppercase tracking-wider mb-2" style={{ color: "color-mix(in oklab, var(--foreground) 45%, transparent)" }}>This Week</div>
            {[
              { day: "Mon", time: "10:00 AM", client: "Sarah Chen", service: "Strategy Session", status: "Confirmed", statusColor: "#1E6B45" },
              { day: "Wed", time: "2:00 PM", client: "Marcus Lee", service: "Consulting Call", status: "Pending", statusColor: "#7A520D" },
              { day: "Fri", time: "11:30 AM", client: "Priya Patel", service: "Design Review", status: "Confirmed", statusColor: "#1E6B45" },
            ].map((b, i) => (
              <div key={i} className="flex items-center gap-3 py-2" style={{ borderBottom: i < 2 ? "1px solid rgba(212,146,42,0.06)" : "none" }}>
                <div className="w-10 text-center">
                  <div className="text-[10px]" style={{ color: "color-mix(in oklab, var(--foreground) 40%, transparent)" }}>{b.day}</div>
                  <div className="text-xs font-bold" style={{ color: "var(--color-amber-ink)" }}>{b.time.split(" ")[0]}</div>
                  <div className="text-[9px]" style={{ color: "color-mix(in oklab, var(--foreground) 40%, transparent)" }}>{b.time.split(" ")[1]}</div>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold" style={{ color: "var(--foreground)" }}>{b.client}</div>
                  <div className="text-[10px]" style={{ color: "color-mix(in oklab, var(--foreground) 50%, transparent)" }}>{b.service}</div>
                </div>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: `${b.statusColor}18`, color: b.statusColor }}>{b.status}</span>
              </div>
            ))}
          </div>
          <div className="rounded-lg p-3 flex items-center gap-3" style={{ background: "rgba(212,146,42,0.05)", border: "1px solid rgba(212,146,42,0.14)" }}>
            <Zap className="w-4 h-4 flex-shrink-0" style={{ color: "var(--color-amber-ink)" }} />
            <span className="text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)" }}>Booking details stay visible in the shared workflow</span>
          </div>
        </div>
      ),
    },
    {
      icon: FileText,
      label: "Invoice workflow",
      heading: "Turn completed work into a clear invoice.",
      body: "Build, send, track, and follow up on invoices from the same client and job context—without losing the details that support the charge.",
      panel: (
        <div className="space-y-3">
          <div className="rounded-lg overflow-hidden" style={{ border: "1px solid rgba(212,146,42,0.12)" }}>
            <div className="px-3 py-2 flex items-center justify-between" style={{ background: "var(--muted)", borderBottom: "1px solid rgba(212,146,42,0.08)" }}>
              <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: "color-mix(in oklab, var(--foreground) 45%, transparent)" }}>Recent Invoices</span>
              <span className="text-[10px] font-bold" style={{ color: "var(--brand-teal)" }}>$12,400 this month</span>
            </div>
            {[
              { id: "INV-0044", client: "Sarah Chen", amount: "$2,400", status: "Paid", color: "var(--brand-teal)" },
              { id: "INV-0043", client: "James Wu", amount: "$3,200", status: "Paid", color: "var(--brand-teal)" },
              { id: "INV-0042", client: "Marcus Lee", amount: "$1,800", status: "Overdue", color: "#C0392B" },
              { id: "INV-0041", client: "Priya Patel", amount: "$950", status: "Sent", color: "var(--color-amber-ink)" },
            ].map((inv, i) => (
              <div key={i} className="px-3 py-2.5 flex items-center gap-3" style={{ borderBottom: i < 3 ? "1px solid rgba(212,146,42,0.06)" : "none" }}>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold" style={{ color: "var(--foreground)" }}>{inv.id} · {inv.client}</div>
                </div>
                <span className="text-xs font-bold" style={{ color: "var(--foreground)" }}>{inv.amount}</span>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: `${inv.color}18`, color: inv.color }}>{inv.status}</span>
              </div>
            ))}
          </div>
          <div className="rounded-lg p-3 flex items-center gap-3" style={{ background: "rgba(212,146,42,0.05)", border: "1px solid rgba(212,146,42,0.14)" }}>
            <Brain className="w-4 h-4 flex-shrink-0" style={{ color: "var(--color-amber-ink)" }} />
            <span className="text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)" }}>AI drafted a payment reminder for Marcus Lee</span>
          </div>
        </div>
      ),
    },
    {
      icon: Mail,
      label: "AI Follow-Ups",
      heading: "A thoughtful starting point for follow-ups.",
      body: "Generate a personalized email draft from a client's history, tone, and relationship stage. Review, edit, and send it when it feels right.",
      panel: (
        <div className="space-y-3">
          <div className="rounded-lg p-3" style={{ background: "var(--muted)", border: "1px solid rgba(212,146,42,0.12)" }}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: "color-mix(in oklab, var(--foreground) 45%, transparent)" }}>AI Draft — Marcus Lee</span>
              <span className="tag" style={{ background: "rgba(212,146,42,0.12)", color: "var(--color-amber-ink)", border: "1px solid rgba(212,146,42,0.25)", fontSize: "0.6rem" }}>Ready to Send</span>
            </div>
            <div className="text-xs mb-1 font-semibold" style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)" }}>Subject: Checking in — your Q2 strategy</div>
            <div className="text-[11px] leading-relaxed" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>
              Hi Marcus, I wanted to check in after our last session. Given the goals we discussed around Q2 growth, I think now would be a great time to schedule a follow-up...
            </div>
            <div className="flex gap-2 mt-3">
              <span className="btn-amber text-[10px] inline-block" style={{ padding: "0.3rem 0.75rem" }} aria-hidden="true">Send Now</span>
              <span className="text-[10px] px-3 py-1 rounded inline-block" style={{ background: "color-mix(in oklab, var(--foreground) 6%, transparent)", color: "color-mix(in oklab, var(--foreground) 60%, transparent)", border: "1px solid color-mix(in oklab, var(--foreground) 10%, transparent)" }} aria-hidden="true">Edit</span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Drafts Ready", value: "5", color: "var(--color-amber-ink)" },
              { label: "Sent This Mo", value: "18", color: "var(--brand-teal)" },
              { label: "Response Rate", value: "74%", color: "var(--brand-teal)" },
            ].map(s => (
              <div key={s.label} className="rounded-lg p-2.5 text-center" style={{ background: "var(--muted)", border: "1px solid rgba(212,146,42,0.08)" }}>
                <div className="font-bold text-sm" style={{ color: s.color }}>{s.value}</div>
                <div className="text-[9px] mt-0.5" style={{ color: "color-mix(in oklab, var(--foreground) 45%, transparent)" }}>{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      ),
    },
    {
      icon: BarChart3,
      label: "Workspace Analytics",
      heading: "Insights, not just numbers.",
      body: "Review MRR, client acquisition, booking trends, and revenue forecasts from the latest data in your workspace.",
      panel: (
        <div className="space-y-3">
          <div className="rounded-lg p-3" style={{ background: "var(--muted)", border: "1px solid rgba(212,146,42,0.12)" }}>
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: "color-mix(in oklab, var(--foreground) 45%, transparent)" }}>Revenue — Last 6 Months</span>
            </div>
            <svg viewBox="0 0 240 60" className="w-full" style={{ height: 60 }} aria-hidden="true">
              <defs>
                <linearGradient id="bar-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#D4922A" stopOpacity="0.7" />
                  <stop offset="100%" stopColor="#D4922A" stopOpacity="0.15" />
                </linearGradient>
              </defs>
              {[28, 36, 32, 44, 40, 56].map((h, i) => (
                <rect key={i} x={i * 40 + 4} y={60 - h} width="28" height={h} rx="3" fill="url(#bar-fill)" />
              ))}
              {["Jan","Feb","Mar","Apr","May","Jun"].map((m, i) => (
                <text key={i} x={i * 40 + 18} y={60} textAnchor="middle" style={{ fontSize: 7, fill: "color-mix(in oklab, var(--foreground) 35%, transparent)" }}>{m}</text>
              ))}
            </svg>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: "MRR", value: "$8,240", change: "+12%", up: true },
              { label: "Avg Session", value: "$242", change: "+8%", up: true },
              { label: "Churn Rate", value: "2.1%", change: "-0.4%", up: false },
              { label: "LTV", value: "$4,800", change: "+19%", up: true },
            ].map(s => (
              <div key={s.label} className="rounded-lg p-2.5" style={{ background: "var(--muted)", border: "1px solid rgba(212,146,42,0.08)" }}>
                <div className="text-[9px]" style={{ color: "color-mix(in oklab, var(--foreground) 45%, transparent)" }}>{s.label}</div>
                <div className="font-bold text-sm" style={{ color: "var(--foreground)" }}>{s.value}</div>
                <div className="text-[9px]" style={{ color: s.up ? "#1E6B45" : "#C0392B" }}>{s.change}</div>
              </div>
            ))}
          </div>
        </div>
      ),
    },
  ];

  const active = tabs[activeTab];

  return (
    <section id="how-it-works" className="py-16" style={{ background: "var(--background)" }}>
      <div className="container">
        <Reveal>
        <div className="text-center mb-12">
          <div className="section-label mb-3">See how it works</div>
          <h2 style={{ fontWeight: 800, fontSize: "clamp(1.8rem, 3.5vw, 2.75rem)", color: "var(--foreground)", letterSpacing: "-0.025em" }}>
            From first hello to paid invoice
          </h2>
          <p className="mt-3 mx-auto" style={{ color: "color-mix(in oklab, var(--foreground) 60%, transparent)", fontSize: "1.0625rem", maxWidth: 480 }}>
            Four practical tools for the work you already do.
          </p>
        </div>
        </Reveal>

        <Reveal cascade>
        <div className="grid lg:grid-cols-[1fr_420px] gap-10 items-start">
          {/* Left — tab list + copy */}
          <div>
            <div className="space-y-2 mb-8">
              {tabs.map((tab, i) => (
                <button
                  key={i}
                  onClick={() => setActiveTab(i)}
                  className="w-full text-left rounded-xl p-4 transition-all duration-200"
                  style={{
                    background: activeTab === i ? "rgba(212,146,42,0.08)" : "transparent",
                    border: activeTab === i ? "1px solid rgba(212,146,42,0.22)" : "1px solid transparent",
                    cursor: "pointer",
                  }}
                  aria-pressed={activeTab === i}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                      style={{
                        background: activeTab === i ? "rgba(212,146,42,0.10)" : "color-mix(in oklab, var(--foreground) 4%, transparent)",
                        border: activeTab === i ? "1px solid rgba(212,146,42,0.30)" : "1px solid color-mix(in oklab, var(--foreground) 10%, transparent)",
                      }}
                    >
                      <tab.icon className="w-4 h-4" style={{ color: activeTab === i ? "#D4922A" : "color-mix(in oklab, var(--foreground) 45%, transparent)" }} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm" style={{ color: activeTab === i ? "var(--foreground)" : "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>
                        {tab.label}
                      </div>
                      {activeTab === i && (
                        <div className="text-xs mt-0.5" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>
                          {tab.body}
                        </div>
                      )}
                    </div>
                    {activeTab === i && (
                      <div className="w-1 self-stretch rounded-full flex-shrink-0" style={{ background: "rgba(212,146,42,0.15)" }}>
                        <div
                          className="w-full rounded-full"
                          style={{ height: `${progress}%`, background: "#D4922A", transition: "height 0.1s linear" }}
                        />
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>

            {/* Step numbers */}
            <div className="hidden lg:flex items-center gap-4 pt-2" style={{ borderTop: "1px solid color-mix(in oklab, var(--foreground) 6%, transparent)" }}>
              {["01 Set up in minutes", "02 Clients self-book", "03 Review AI drafts", "04 Track the work"].map((s, i) => (
                <div key={i} className="text-[10px] font-semibold" style={{ color: "color-mix(in oklab, var(--foreground) 30%, transparent)" }}>{s}</div>
              ))}
            </div>
          </div>

          {/* Right — animated UI panel */}
          <div
            className="rounded-xl overflow-hidden"
            style={{ background: "var(--background)", border: "1px solid rgba(212,146,42,0.18)" }}
          >
            {/* Window chrome */}
            <div className="flex items-center gap-2 px-4 py-3" style={{ background: "var(--muted)", borderBottom: "1px solid rgba(212,146,42,0.10)" }}>
              <div className="w-2.5 h-2.5 rounded-full" style={{ background: "#C0392B" }} />
              <div className="w-2.5 h-2.5 rounded-full" style={{ background: "#D4922A" }} />
              <div className="w-2.5 h-2.5 rounded-full" style={{ background: "#1E6B45" }} />
              <div className="flex items-center gap-1.5 ml-3">
                <active.icon className="w-3 h-3" style={{ color: "var(--color-amber-ink)" }} />
                <span className="text-xs font-mono" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>TrueAxis HQ — {active.label}</span>
              </div>
            </div>
            <div className="p-4">
              {active.panel}
            </div>
          </div>
        </div>
        </Reveal>
      </div>
    </section>
  );
}

// ─── Client Pulse Showcase ────────────────────────────────────────────────────
function ClientPulseShowcase() {
  const clients = [
    { name: "Sarah Chen", role: "Life Coach", score: 94, status: "Upsell Ready", color: "#7A520D", days: 2, revenue: "$3,200" },
    { name: "Marcus Lee", role: "Consultant", score: 62, status: "Going Silent", color: "var(--brand-teal)", days: 18, revenue: "$1,800" },
    { name: "Priya Patel", role: "Designer", score: 28, status: "Churn Risk", color: "#8C2417", days: 47, revenue: "$950" },
    { name: "James Wu", role: "Developer", score: 81, status: "Healthy", color: "var(--brand-teal)", days: 5, revenue: "$4,100" },
  ];

  return (
    <section className="py-16" style={{ background: "var(--background)" }}>
      <div className="container">
        <Reveal>
        <div className="grid lg:grid-cols-2 gap-16 items-center">
          {/* Left — copy */}
          <div>
            <div className="flex items-center gap-3 mb-6">
              <span className="h-px w-8" style={{ background: "color-mix(in oklab, var(--foreground) 30%, transparent)" }} />
              <span className="ledger-label flex items-center gap-2">
                <Sparkles className="w-3 h-3" style={{ color: "var(--color-amber-ink)" }} />
                Built into the workspace
              </span>
            </div>
            <h2 style={{ fontWeight: 800, fontSize: "clamp(1.8rem, 3.5vw, 2.75rem)", color: "var(--foreground)", letterSpacing: "-0.025em", lineHeight: 1.1 }}>
              Client Pulse
              <br />
              <span style={{ color: "var(--color-amber-ink)" }}>See which relationships may need attention.</span>
            </h2>
            <p className="mt-4 mb-8" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)", fontSize: "1.0625rem", lineHeight: 1.7 }}>
              Client Pulse analyzes recorded booking, invoice, revenue, and contact signals when you run an analysis. It highlights patterns that may need attention and can generate a draft for you to review.
            </p>
            <div className="space-y-3">
              {[
                { icon: Activity, text: "Signal-based scoring: recency, bookings, revenue, contact history, and more" },
                { icon: Target, text: "Reviewable relationship flags: Churn Risk · Going Silent · Upsell Ready · Healthy" },
                { icon: Brain, text: "AI-generated outreach drafts you can edit and save to Follow-Ups" },
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded flex items-center justify-center flex-shrink-0 mt-0.5" style={{ background: "rgba(212,146,42,0.08)", border: "1px solid rgba(212,146,42,0.18)" }}>
                    <item.icon className="w-4 h-4" style={{ color: "var(--color-amber-ink)" }} />
                  </div>
                  <p className="text-sm" style={{ color: "color-mix(in oklab, var(--foreground) 80%, transparent)", lineHeight: 1.65 }}>{item.text}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Right — example UI preview */}
          <div className="retro-card overflow-hidden" style={{ border: "1px solid rgba(212,146,42,0.18)" }}>
            <div className="px-5 py-3 flex items-center justify-between" style={{ background: "var(--muted)", borderBottom: "1px solid rgba(212,146,42,0.10)" }}>
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4" style={{ color: "var(--color-amber-ink)" }} />
                <span style={{ fontWeight: 600, fontSize: "0.875rem", color: "var(--foreground)" }}>Client Pulse</span>
              </div>
              <span className="tag tag-amber">Example preview</span>
            </div>
            <div className="p-4 space-y-2">
              {clients.map((c, i) => (
                <div key={i} className="rounded-lg p-3 flex items-center gap-3" style={{ background: "var(--background)", border: "1px solid color-mix(in oklab, var(--foreground) 4%, transparent)" }}>
                  {/* Score ring */}
                  <div className="relative w-10 h-10 flex-shrink-0">
                    <svg viewBox="0 0 36 36" className="w-10 h-10 -rotate-90">
                      <circle cx="18" cy="18" r="15" fill="none" stroke="color-mix(in oklab, var(--foreground) 5%, transparent)" strokeWidth="3" />
                      <circle cx="18" cy="18" r="15" fill="none" stroke={c.color} strokeWidth="3" strokeDasharray={`${(c.score / 100) * 94.25} 94.25`} strokeLinecap="round" />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-xs font-bold" style={{ color: c.color }}>
                      {c.score}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm" style={{ color: "var(--foreground)" }}>{c.name}</span>
                      <span className="tag" style={{ background: `${c.color}18`, color: c.color, border: `1px solid ${c.color}28`, fontSize: "0.58rem" }}>{c.status}</span>
                    </div>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 60%, transparent)" }}>{c.role}</span>
                      <span className="text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>·</span>
                      <span className="text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 60%, transparent)" }}>{c.days}d ago</span>
                      <span className="text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>·</span>
                      <span className="text-xs font-semibold" style={{ color: "var(--color-amber-ink)" }}>{c.revenue}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="px-5 py-3" style={{ background: "rgba(212,146,42,0.03)", borderTop: "1px solid rgba(212,146,42,0.08)" }}>
              <div className="flex items-start gap-2">
                <Brain className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" style={{ color: "var(--color-amber-ink)" }} />
                <p className="text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)" }}>
                  <strong style={{ color: "var(--color-amber-ink)" }}>AI:</strong> Priya hasn't booked in 47 days. Her revenue is down 40%. Re-engagement email drafted and ready to send.
                </p>
              </div>
            </div>
          </div>
        </div>
        </Reveal>
      </div>
    </section>
  );
}

// ─── Product Principles ────────────────────────────────────────────────────────
function ProductPrinciplesSection() {
  const principles = [
    { icon: Calendar, title: "From inquiry to appointment", detail: "Capture leads, collect estimate photos, schedule appointments, and keep every client detail together." },
    { icon: Briefcase, title: "Work you can prove", detail: "Organize milestones, updates, checklists, time, receipts, and before-and-after proof in a single job workspace." },
    { icon: Shield, title: "Built for trust", detail: "Client portals, scoped access, revocable links, and clear billing keep collaboration professional and private." },
  ];
  return (
    <section className="py-16" style={{ background: "var(--background)" }}>
      <div className="container">
        <Reveal>
        <div className="text-center mb-8">
          <div className="section-label mb-3">A clearer way to operate</div>
          <h2 style={{ fontWeight: 800, fontSize: "clamp(1.8rem, 3.5vw, 2.75rem)", color: "var(--foreground)", letterSpacing: "-0.025em" }}>
            One source of truth for client work.
          </h2>
        </div>
        </Reveal>

        <Reveal cascade>
        <div className="grid md:grid-cols-3 gap-6">
          {principles.map((item, i) => {
            const Icon = item.icon;
            return (
            <div key={i} className="retro-card card-lift p-6">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: "rgba(212,146,42,0.12)", color: "var(--color-amber-ink)" }}>
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold" style={{ color: "var(--foreground)" }}>{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: "color-mix(in oklab, var(--foreground) 72%, transparent)" }}>{item.detail}</p>
            </div>
          )})}
        </div>
        </Reveal>
      </div>
    </section>
  );
}

// ─── Email Capture / CTA ──────────────────────────────────────────────────────
function EmailCapture({ onCTA }: { onCTA: () => void }) {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const captureLead = trpc.leads.capture.useMutation();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes("@")) { toast.error("Please enter a valid email address."); return; }
    try {
      await captureLead.mutateAsync({ email, source: "homepage-cta" });
      setSubmitted(true);
      toast.success("You're on the list. Thanks for your interest!");
    } catch {
      onCTA();
    }
  };

  return (
    <section className="py-16" style={{ background: "#1B2D4F" }}>
        <Reveal>
      <div className="container text-center max-w-2xl mx-auto">
        <div className="section-label on-dark mb-4">Start Today</div>
          <h2 style={{ fontWeight: 800, fontSize: "clamp(1.8rem, 3.5vw, 2.75rem)", color: "var(--foreground)", letterSpacing: "-0.025em" }}>
          Your business command center is waiting.
        </h2>
        <p className="mt-4 mb-10" style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)", fontSize: "1.0625rem" }}>
          Bring your clients, bookings, invoices, and follow-ups into one focused workspace built for independent professionals.
        </p>

        {submitted ? (
          <div className="inline-flex items-center gap-3 px-6 py-4 rounded-lg" style={{ background: "rgba(212,146,42,0.08)", border: "1px solid rgba(212,146,42,0.22)" }}>
            <CheckCircle className="w-5 h-5" style={{ color: "var(--color-amber-ink)" }} />
            <span style={{ color: "var(--foreground)", fontWeight: 600 }}>You're on the list — thanks for your interest!</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3 max-w-md mx-auto">
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="your@email.com"
              className="form-input flex-1"
              aria-label="Email address"
              required
            />
            <button type="submit" className="btn-amber whitespace-nowrap" disabled={captureLead.isPending}>
              {captureLead.isPending ? "Saving…" : "Get Early Access"}
            </button>
          </form>
        )}

        <p className="mt-4 text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>
          We record your interest and keep your details in the TrueAxis HQ workspace.
        </p>
      </div>
        </Reveal>
    </section>
  );
}

// ─── FAQ Section ─────────────────────────────────────────────────────────────
const HOME_FAQS = [
  { q: "How can I explore TrueAxis HQ?", a: "Create an account with an invitation code to explore the workspace. Available workflows and billing configuration are confirmed during onboarding." },
  { q: "How does the AI follow-up feature work?", a: "TrueAxis HQ analyzes each client's booking history, invoice activity, and engagement signals to generate a personalized follow-up email in one click. You review and send — the AI does the drafting." },
  { q: "Can I accept payments through TrueAxis HQ?", a: "When Stripe payment configuration is active for your workspace, clients can use the available checkout flow for invoices. Payment availability is confirmed in your billing settings." },
  { q: "Do I need to install anything?", a: "No. TrueAxis HQ is a fully web-based platform. It works on any device with a browser. You can also install it as a PWA (Progressive Web App) on your phone for a native app experience." },
  { q: "Can clients book appointments without creating an account?", a: "Yes. Your public booking page allows clients to schedule sessions without signing up. You get a unique URL (e.g. trueaxishq.com/book/yourname) to share on your website or social profiles." },
  { q: "What happens to my data if I cancel?", a: "Use the workspace export tools for the information available to your account. Contact support for account-specific data and cancellation questions." },
];

function FAQSection() {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section className="py-20 px-6" style={{ background: "var(--background)" }}>
      <div className="max-w-3xl mx-auto">
        <Reveal>
        <div className="text-center mb-12">
          <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold mb-4" style={{ background: "rgba(212,146,42,0.12)", color: "var(--color-amber-ink)" }}>FAQ</span>
          <h2 className="text-3xl md:text-4xl font-extrabold mb-3" style={{ color: "var(--foreground)", letterSpacing: "-0.02em" }}>Frequently Asked Questions</h2>
          <p className="text-[var(--foreground-soft)] text-base">Everything you need to know before getting started.</p>
        </div>
        </Reveal>
        <div className="space-y-3">
          {HOME_FAQS.map((faq, i) => (
            <div key={i} className="rounded-xl border overflow-hidden" style={{ borderColor: open === i ? "rgba(212,146,42,0.4)" : "color-mix(in oklab, var(--border) 80%, transparent)", background: open === i ? "rgba(212,146,42,0.04)" : "var(--card)" }}>
              <button
                type="button"
                className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-inset min-h-11"
                onClick={() => setOpen(open === i ? null : i)}
                aria-expanded={open === i}
                aria-controls={`home-faq-panel-${i}`}
                id={`home-faq-trigger-${i}`}
              >
                <span className="text-sm font-semibold text-[var(--foreground)] pr-4">{faq.q}</span>
                <span className="flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: open === i ? "#D4922A" : "color-mix(in oklab, var(--foreground) 10%, transparent)" }} aria-hidden="true">
                  <span className="text-xs font-bold" style={{ color: open === i ? "#FFFFFF" : "var(--foreground)" }}>{open === i ? "−" : "+"}</span>
                </span>
              </button>
              {open === i && (
                <div id={`home-faq-panel-${i}`} role="region" aria-labelledby={`home-faq-trigger-${i}`} className="px-5 pb-4">
                  <p className="text-sm text-[var(--foreground-soft)] leading-relaxed">{faq.a}</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="text-center text-sm text-[var(--muted-foreground)] mt-10">
          Still have questions? <a href="/contact" className="text-amber-ink hover:underline font-medium inline-block py-1">Contact our team →</a>
        </p>
      </div>
    </section>
  );
}
// ─── Footer ────────────────────────────────────────────────────────────────────────────────
function Footer() {
  const [, navigate] = useLocation();

  const sections = [
    {
      title: "Product",
      links: [
        { label: "Features", action: () => scrollToId("features") },
        { label: "Pricing", action: () => navigate("/pricing") },
        { label: "Compare", action: () => navigate("/compare") },
        { label: "Sign In", action: () => navigate("/login") },
        { label: "Changelog", action: () => navigate("/changelog") },
        { label: "System Status", action: () => navigate("/status") },
      ],
    },
    {
      title: "Company",
      links: [
        { label: "About", action: () => navigate("/about") },
        { label: "Contact", action: () => navigate("/contact") },
        { label: "Careers", action: () => { window.location.href = "mailto:careers@trueaxishq.com"; } },
        { label: "Press", action: () => { window.location.href = "mailto:press@trueaxishq.com"; } },
      ],
    },
    {
      title: "Legal",
      links: [
        { label: "Privacy Policy", action: () => navigate("/privacy") },
        { label: "Terms of Service", action: () => navigate("/terms") },
        { label: "Help Center", action: () => navigate("/help") },
        { label: "Security", action: () => navigate("/security") },
      ],
    },
  ];
  return (
    <footer style={{ background: "var(--background)", borderTop: "1px solid rgba(212,146,42,0.12)" }}>
      <div className="container pt-16 pb-10 page-bottom">
        <nav aria-label="Footer" className="grid grid-cols-2 md:grid-cols-4 gap-8 md:gap-10 mb-12">
          {/* Brand */}
          <div>
            <div className="flex items-center mb-4">
              <img
                src={TRUEAXIS_LOGO_URL}
                alt="TrueAxis HQ"
                className="h-9 w-auto object-contain"
              />
            </div>
            <p className="text-sm mb-4" style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)", lineHeight: 1.7 }}>
              A practical home base for freelancers and small service teams.
            </p>
            <p className="text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 52%, transparent)" }}>More ways to connect will be added as TrueAxis HQ grows.</p>
          </div>

          {/* Link columns */}
          {sections.map(sec => (
            <div key={sec.title}>
              <h4 className="text-xs font-bold uppercase tracking-widest mb-4" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>
                {sec.title}
              </h4>
              <ul className="space-y-2.5">
                {sec.links.map(l => (
                  <li key={l.label}>
                    <button
                      type="button"
                      onClick={l.action}
                      className="text-sm animated-underline py-1.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
                      style={{ color: "color-mix(in oklab, var(--foreground) 75%, transparent)", background: "none", border: "none", minHeight: "auto", minWidth: "auto" }}
                    >
                      {l.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="amber-line mb-6" />
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs" style={{ color: "color-mix(in oklab, var(--foreground) 55.0%, transparent)" }}>
          <p>© {new Date().getFullYear()} TrueAxis HQ. All rights reserved.</p>
          <p>Built for the independent professional.</p>
        </div>
      </div>
    </footer>
  );
}

// ─── Main Export ──────────────────────────────────────────────────────────────
export default function Home() {
  const [modalOpen, setModalOpen] = useState(false);
  const [, navigate] = useLocation();

  // If the user is already authenticated, skip the landing page and go straight to the dashboard
   const meQuery = trpc.auth.me.useQuery(undefined, { retry: false, refetchOnWindowFocus: false });
  useEffect(() => {
    document.title = "TrueAxis HQ — A calmer way to run your service business";
  }, []);
  useEffect(() => {
    if (!meQuery.isLoading && meQuery.data) {
      // User is logged in — redirect to dashboard
      navigate("/dashboard");
    }
  }, [meQuery.isLoading, meQuery.data, navigate]);

  // While checking auth, show a minimal dark loader so there's no flash of the landing page
  if (meQuery.isLoading) {
    return (
          <div style={{ background: "var(--background)", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}
        role="status"
        aria-label="Loading"
      >
        <div style={{ textAlign: "center" }}>
          <div style={{ width: 48, height: 48, borderRadius: 12, background: "rgba(212,146,42,0.10)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px" }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" style={{ animation: "spin 1s linear infinite" }}>
              <circle cx="12" cy="12" r="10" stroke="#D4922A" strokeWidth="2" strokeDasharray="31.4" strokeDashoffset="10" strokeLinecap="round" />
            </svg>
          </div>
          <p style={{ color: "color-mix(in oklab, var(--foreground) 65%, transparent)", fontSize: 13 }}>Loading…</p>
        </div>
      </div>
    );
  }

  // If user is authenticated, render nothing (redirect is in flight)
  if (meQuery.data) return null;

  return (
    <div style={{ background: "var(--background)", minHeight: "100vh", overflowX: "hidden" }}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-[#1C2333] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:outline-none focus:ring-2 focus:ring-[#D4922A]"
      >
        Skip to main content
      </a>
      <Nav onCTA={() => setModalOpen(true)} />
      <main id="main-content" tabIndex={-1} className="outline-none">
        <Hero onCTA={() => setModalOpen(true)} />
        <TickerBar />
        <StatsBar />
        <FeaturesSection />
        <HowItWorksSection />
        <ClientPulseShowcase />
        <ProductPrinciplesSection />
        <EmailCapture onCTA={() => setModalOpen(true)} />
        <FAQSection />
      </main>
      <Footer />
      <OnboardingModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  );
}
