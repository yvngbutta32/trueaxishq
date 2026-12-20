import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  PENDING_CHECKOUT_LEASE_MS,
  createPendingCheckoutMarker,
  isStalePendingCheckoutMarker,
} from "./checkoutSessionLock";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");

function section(startMarker: string, endMarker: string) {
  const start = routers.indexOf(startMarker);
  const end = routers.indexOf(endMarker, start);
  return routers.slice(start, end);
}

describe("full-app audit round 13: confirmed fixes", () => {
  it("rejects impossible calendar dates in the accounting export range", () => {
    const sectionStart = routers.indexOf("accountingExport: protectedProcedure");
    const sectionEnd = routers.indexOf("    create: protectedProcedure", sectionStart);
    const accounting = routers.slice(sectionStart, sectionEnd);
    expect(accounting).toContain('from: z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/, "from must be YYYY-MM-DD").refine(isValidDateOnly, "from must be a real date").optional()');
    expect(accounting).toContain('to: z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/, "to must be YYYY-MM-DD").refine(isValidDateOnly, "to must be a real date").optional()');
  });

  it("marks the invoice reminder follow-up as sent only after configured SMTP accepts it", () => {
    const reminder = section("sendReminder: protectedProcedure", "stats: protectedProcedure");
    expect(reminder).toContain("const followUpId = Number((followUpResult as any).insertId)");
    expect(reminder).toContain("if (emailSent && followUpId)");
    expect(reminder).toContain('set({ status: "sent", sentAt: new Date() })');
    expect(reminder).toContain("eq(followUps.id, followUpId), eq(followUps.userId, ctx.user.id)");
    expect(reminder.indexOf("emailSent = wasAcceptedByConfiguredSmtp(result)")).toBeLessThan(reminder.indexOf("set({ status: \"sent\", sentAt: new Date() })"));
  });

  it("locks portal checkout creation per invoice and requires a Stripe checkout URL", () => {
    const portalStart = routers.indexOf("payInvoice: publicProcedure");
    const portalEnd = routers.indexOf("getBookingAvailability: publicProcedure", portalStart);
    const pay = routers.slice(portalStart, portalEnd);
    expect(pay).toContain("pendingSessionMarker");
    expect(pay).toContain("paymentAttemptCount: sql`${invoices.paymentAttemptCount} + 1`");
    expect(pay).toContain("eq(invoices.userId, portalRecord.userId)");
    expect(pay).toContain("eq(invoices.clientId, portalRecord.clientId)");
    expect(pay).toContain('ne(invoices.status, "draft")');
    expect(pay).toContain("isNull(invoices.activeStripeCheckoutSessionId)");
    expect(pay).toContain("if (!claimed[0].affectedRows)");
    expect(pay).toContain("A payment session is already being created. Please try again.");
    expect(pay).toContain('if (!session.url) throw new Error("Stripe did not return a checkout URL.")');
    expect(pay).toContain("eq(invoices.activeStripeCheckoutSessionId, pendingSessionMarker)");
    expect(pay).toContain("if (!stored[0].affectedRows)");
    expect(pay).toContain("paymentAttemptCount: sql`GREATEST(${invoices.paymentAttemptCount} - 1, 0)`");
    expect(pay.indexOf("if (!session.url)")).toBeLessThan(pay.indexOf("return { checkoutUrl: session.url };"));
  });

  it("releases a stale pending checkout lease without stealing a fresh lock", () => {
    const now = 1_800_000_000_000;
    const marker = createPendingCheckoutMarker(now);
    expect(marker.startsWith("pending_")).toBe(true);
    expect(marker.length).toBeLessThanOrEqual(128);
    expect(isStalePendingCheckoutMarker(marker, null, now)).toBe(false);
    expect(isStalePendingCheckoutMarker(marker, null, now + PENDING_CHECKOUT_LEASE_MS - 1)).toBe(false);
    expect(isStalePendingCheckoutMarker(marker, null, now + PENDING_CHECKOUT_LEASE_MS)).toBe(true);
    expect(isStalePendingCheckoutMarker("pending_legacyhex", new Date(now - PENDING_CHECKOUT_LEASE_MS - 1), now)).toBe(true);
    expect(isStalePendingCheckoutMarker("pending_legacyhex", new Date(now - 1000), now)).toBe(false);
    expect(isStalePendingCheckoutMarker("cs_live_123", new Date(0), now)).toBe(false);

    const portalStart = routers.indexOf("payInvoice: publicProcedure");
    const portalEnd = routers.indexOf("getBookingAvailability: publicProcedure", portalStart);
    const pay = routers.slice(portalStart, portalEnd);
    expect(pay).toContain("const existingPendingMarker = inv.activeStripeCheckoutSessionId");
    expect(pay).toContain("isStalePendingCheckoutMarker(existingPendingMarker, inv.updatedAt)");
    expect(pay).toContain("eq(invoices.activeStripeCheckoutSessionId, existingPendingMarker)");
    expect(pay).toContain("const pendingSessionMarker = createPendingCheckoutMarker();");
    expect(pay).toContain("updatedAt: new Date()");
  });
});
