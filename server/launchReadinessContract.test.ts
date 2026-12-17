import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { readDashboardBundle } from "./dashboardBundle";
import { resolve } from "node:path";

const routerSource = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
const dashboardSource = readDashboardBundle();

describe("launch readiness contract", () => {
  it("reports setup signals without returning SMTP credentials", () => {
    const start = routerSource.indexOf("launchReadiness: protectedProcedure");
    const end = routerSource.indexOf("updateProfile: protectedProcedure", start);
    const source = routerSource.slice(start, end);
    expect(source).toContain("getEmailDeliveryStatus()");
    expect(source).toContain("eq(clientPortalTokens.revoked, false)");
    expect(source).toContain("email: { configured: email.configured, sender: email.sender, host: email.host, port: email.port, secure: email.secure, issues: email.issues }");
    expect(source).not.toContain("SMTP_PASS");
    expect(source).not.toContain("SMTP_USER");
  });

  it("registers Launch Readiness as a protected owner workspace", () => {
    expect(dashboardSource).toContain('panel: "launch"');
    expect(dashboardSource).toContain('<LaunchReadiness onNavigate={setActiveWithScroll} />');
  });

  it("keeps liveness distinct from database readiness in the shipped server", () => {
    // The operator runbooks are intentionally kept out of this public repo, so the
    // contract is asserted against the code that actually serves those endpoints.
    const entry = readFileSync(resolve(process.cwd(), "server/_core/index.ts"), "utf8");
    const healthStart = entry.indexOf('app.get("/api/health"');
    const readyStart = entry.indexOf('app.get("/api/ready"');
    expect(healthStart).toBeGreaterThan(-1);
    expect(readyStart).toBeGreaterThan(healthStart);
    const healthRoute = entry.slice(healthStart, readyStart);
    expect(healthRoute).toContain('status: "ok"');
    // liveness must not depend on the database, readiness must
    expect(healthRoute).not.toContain("isDatabaseAvailable");
    expect(entry).toContain('status: ready ? "ready" : "not_ready"');
  });
});

describe("private launch tooling stays out of the repo", () => {
  // Owner decision (Dec 17 2026): how the site is launched is private. These files
  // live in the operator's private workspace, never in this public repo.
  const forbidden = [
    "docs/working-notes/DEPLOY-GUIDE.md",
    "docs/working-notes/oracle-deploy-runbook.md",
    "docs/ORACLE-LAUNCH-INPUTS-CHECKLIST.md",
    "docs/working-notes/credential-intake.md",
    "docs/email-delivery-launch-checklist.md",
    "scripts/oracle-setup.sh",
    "scripts/oracle-rebuild.sh",
    "scripts/server-recovery.sh",
    "scripts/trueaxis-keepwarm.sh",
  ];

  it("does not ship operator deploy scripts or runbooks", () => {
    for (const rel of forbidden) {
      expect(existsSync(resolve(process.cwd(), rel)), `${rel} must not be committed`).toBe(false);
    }
  });
});
