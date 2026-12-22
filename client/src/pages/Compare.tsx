import { TRUEAXIS_LOGO_URL } from "@shared/const";
import { useEffect } from "react";
import { COMPARE_AS_OF, COMPARE_BEHIND, COMPARE_ROWS, type CompetitorKey } from "@shared/compareData";
import { formatChangelogDate } from "@shared/productChangelog";
import { ArrowLeft, ArrowUp, CheckCircle2, ExternalLink, Scale, ShieldAlert } from "lucide-react";
import { useLocation } from "wouter";

const COMPETITOR_NAMES: Record<CompetitorKey, string> = {
  jobber: "Jobber",
  housecallPro: "Housecall Pro",
  serviceTitan: "ServiceTitan",
};

const CARD = "rounded-xl border border-[var(--border)] bg-white p-5";

function SourceLink({ url, label }: { url: string; label: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-xs text-[var(--brand-amber-ink)] hover:underline mt-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A] focus-visible:ring-offset-2"
    >
      <ExternalLink className="w-3 h-3" aria-hidden="true" /> {label}
    </a>
  );
}

function sectionId(feature: string, index: number): string {
  return `compare-${feature.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "row"}-${index}`;
}

function scrollToId(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  const reduceMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
}

export default function Compare() {
  const [, navigate] = useLocation();
  useEffect(() => { document.title = "Compare — TrueAxis HQ"; }, []);

  return (
    <div className="min-h-screen bg-[var(--muted)]" style={{ color: "var(--foreground)" }}>
      <a
        href="#compare-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#1C2333] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to comparison
      </a>
      <div id="compare-content" className="container max-w-3xl mx-auto px-4 py-8">
        <nav className="flex items-center justify-between mb-8 gap-3" aria-label="Compare page navigation">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="flex items-center gap-2 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] rounded px-1 py-1 min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
            aria-label="Back to home"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" /> <img src={TRUEAXIS_LOGO_URL} alt="TrueAxis HQ" className="h-7 w-auto object-contain" />
          </button>
          <button
            type="button"
            onClick={() => navigate("/security")}
            className="text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] rounded px-2 py-1 min-h-9 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
          >
            Security →
          </button>
        </nav>

        <header>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Scale className="w-6 h-6 text-amber-ink" aria-hidden="true" /> Compare
          </h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            An honest look at how TrueAxis HQ stacks up against the field-service apps companies switch between.
            Every competitor statement cites its public source — from research dated {formatChangelogDate(COMPARE_AS_OF)}.
            Prices and plans change; verify before you buy. And because a one-sided comparison is an ad, the last section
            lists what they do better than us today.
          </p>
        </header>

        {/* Jump links keep the long page navigable without a giant sidebar. */}
        <nav aria-label="Jump to a compared feature" className="mt-5 flex flex-wrap gap-2">
          {COMPARE_ROWS.map((row, index) => (
            <button
              key={row.feature}
              type="button"
              onClick={() => scrollToId(sectionId(row.feature, index))}
              className="rounded-full border border-[#D4922A]/25 bg-white px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:border-[#D4922A]/60 hover:bg-[#D4922A]/5 transition-colors min-h-9 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
            >
              {row.feature}
            </button>
          ))}
          <button
            type="button"
            onClick={() => scrollToId("compare-behind")}
            className="rounded-full border border-[#C0392B]/25 bg-white px-3 py-1.5 text-xs font-medium text-[var(--brand-brick-ink)] hover:bg-[#C0392B]/5 transition-colors min-h-9 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C0392B]"
          >
            Where they&apos;re ahead
          </button>
        </nav>

        <div className="mt-6 space-y-6">
          {COMPARE_ROWS.map((row, index) => (
            <section key={row.feature} id={sectionId(row.feature, index)} className={`${CARD} scroll-mt-4`} aria-labelledby={`${sectionId(row.feature, index)}-title`}>
              <h2 id={`${sectionId(row.feature, index)}-title`} className="text-sm font-bold">{row.feature}</h2>

              <div className="mt-3 rounded-lg border border-[#D4922A]/30 bg-[#D4922A]/5 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--brand-amber-ink)] flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> TrueAxis HQ
                </p>
                <p className="text-sm text-[var(--foreground-soft)] mt-1 leading-6">{row.us}</p>
                <p className="text-[11px] text-ink-muted mt-1">
                  Verified by our test suite: {row.usEvidence.join(", ")}
                </p>
              </div>

              <div className="mt-3 space-y-3">
                {(Object.entries(row.competitors) as [CompetitorKey, (typeof row.competitors)[CompetitorKey]][]).map(([key, claim]) =>
                  claim ? (
                    <div key={key}>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{COMPETITOR_NAMES[key]}</p>
                      <p className="text-sm text-[var(--foreground-soft)] leading-6">{claim.summary}</p>
                      <SourceLink url={claim.sourceUrl} label={claim.sourceLabel} />
                    </div>
                  ) : null,
                )}
              </div>
            </section>
          ))}
        </div>

        <section id="compare-behind" className="mt-8 rounded-xl border border-[#C0392B]/25 bg-[#C0392B]/5 p-5 scroll-mt-4" aria-labelledby="compare-behind-title">
          <h2 id="compare-behind-title" className="text-sm font-bold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[var(--brand-brick-ink)]" aria-hidden="true" /> Where they're ahead of us
          </h2>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            No product wins every row. These are the gaps we haven't closed — stated plainly.
          </p>
          <ul className="mt-4 space-y-4">
            {COMPARE_BEHIND.map(b => (
              <li key={b.area}>
                <p className="text-sm font-bold">{b.area}</p>
                <p className="text-sm text-[var(--foreground-soft)] leading-6 mt-1">{b.honest}</p>
              </li>
            ))}
          </ul>
        </section>

        <div className="mt-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs text-[var(--muted-foreground)]">
            Sources for all competitor statements live in our published research notes, and every claim on this page is
            verified against them by an automated test. See the{" "}
            <button type="button" onClick={() => navigate("/changelog")} className="underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]">changelog</button> for what we ship.
          </p>
          <button
            type="button"
            onClick={() => scrollToId("compare-content")}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] min-h-9 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4922A]"
          >
            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" /> Back to top
          </button>
        </div>
      </div>
    </div>
  );
}
