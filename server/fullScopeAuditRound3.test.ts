import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

function serverSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) serverSourceFiles(full, out);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

// Panels accepted by Dashboard's ?panel= deep links (live panels plus legacy aliases).
const VALID_PANELS = new Set([
  "overview", "clients", "scheduling", "jobs", "team", "dispatch", "integrations", "webhooks",
  "billing", "outreach", "deals", "insights", "settings", "ai", "photos", "inventory", "reports",
  "import", "subs", "agency", "executive", "launch", "field",
  "invoices", "followups", "analytics", "pulse", "contracts", "time", "inbox", "testimonials",
  "services", "expenses", "proposals", "automations",
]);

describe("full-scope audit round 3 fixes", () => {
  it("renders legal bullet lists as real ul/li markup", () => {
    const privacy = read("client/src/pages/Privacy.tsx");
    const terms = read("client/src/pages/Terms.tsx");
    const body = read("client/src/components/LegalPolicyBody.tsx");

    expect(privacy).toContain("LegalPolicyBody");
    expect(terms).toContain("LegalPolicyBody");
    expect(privacy).not.toContain("<li class=");
    expect(terms).not.toContain("<li class=");
    expect(body).toContain("<ul key={i}");
    expect(body).toContain("<li key={j}");
    expect(body).toContain('startsWith("- ")');
  });

  it("keeps client rows out of a nested button role", () => {
    const clients = read("client/src/pages/dashboard/ClientsPanel.tsx");
    const labelIndex = clients.indexOf("aria-label={`Open ${c.name} profile`}");
    expect(labelIndex).toBeGreaterThan(-1);
    const opening = clients.slice(labelIndex - 220, labelIndex + 40);
    expect(opening).toContain("<button");
    expect(opening).toContain('type="button"');
    expect(opening).not.toContain('role="button"');
    expect(clients).not.toContain("onKeyDown={e => { if (e.target === e.currentTarget");
    expect(clients).toContain("relative z-10 flex items-center justify-between");
  });

  it("matches visible labels on the mobile nav More button and the account button", () => {
    const mobileNav = read("client/src/pages/dashboard/MobileNav.tsx");
    const dashboard = read("client/src/pages/Dashboard.tsx");

    const moreIndex = mobileNav.indexOf('aria-controls="mobile-all-features"');
    expect(moreIndex).toBeGreaterThan(-1);
    expect(mobileNav.slice(moreIndex - 200, moreIndex)).toContain('aria-label="More — all features"');
    expect(mobileNav.slice(moreIndex - 200, moreIndex)).not.toContain('aria-label="All features"');
    expect(dashboard).toContain('aria-hidden="true" className="w-full h-full gradient-amber');
    expect(dashboard).toMatch(/aria-label=\{`Logged in as \$\{user\?\.name \|\| "User"\}/);
  });

  it("opens the admin login submit with its visible text as the accessible name", () => {
    const adminLogin = read("client/src/pages/AdminLogin.tsx");
    expect(adminLogin).not.toContain('aria-label={adminLogin.isPending ? "Signing in" : "Sign in"}');
    expect(adminLogin).toContain('aria-label={adminLogin.isPending ? "Signing in to Admin" : undefined}');
  });

  it("labels the client portal pay button and photo file input", () => {
    const portal = read("client/src/pages/ClientPortal.tsx");
    expect(portal).toContain('aria-label="Share a photo"');
    expect(portal).toContain('Pay Now — invoice ${inv.invoiceNumber}');
    expect(portal).not.toContain('aria-label={`Pay invoice ${inv.invoiceNumber}`}');
  });

  it("makes horizontal scroll regions keyboard focusable", () => {
    const scheduling = read("client/src/pages/dashboard/SchedulingPanel.tsx");
    const pricing = read("client/src/pages/Pricing.tsx");
    expect(scheduling).toContain('className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="14-day capacity forecast table"');
    expect(pricing).toContain('className="overflow-x-auto" tabIndex={0} role="region" aria-label="Plan comparison table"');
  });

  it("keeps excluded plan features readable on the pricing page", () => {
    const pricing = read("client/src/pages/Pricing.tsx");
    expect(pricing).not.toContain("text-sm opacity-50");
  });

  it("uses only valid dashboard panel ids in server links", () => {
    const files = serverSourceFiles(resolve(ROOT, "server"));
    const bad: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/panel=([a-z-]+)/g)) {
        if (!VALID_PANELS.has(match[1])) bad.push(`${file}: ${match[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("normalizes the older schedule panel alias in Dashboard deep links", () => {
    const dashboard = read("client/src/pages/Dashboard.tsx");
    expect(dashboard).toContain('const normalized = param === "schedule" ? "scheduling" : param;');
    expect(dashboard).toContain("(DEEP_LINK_PANELS as string[]).includes(normalized)");
  });

  it("keeps the privacy and terms copy intact after the list markup change", () => {
    const privacy = read("client/src/pages/Privacy.tsx");
    const terms = read("client/src/pages/Terms.tsx");
    expect(privacy).toContain("not a security certification");
    expect(terms).toContain("qualified legal review");
  });
});
