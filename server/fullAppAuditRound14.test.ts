import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");

function section(startMarker: string, endMarker: string) {
  const start = routers.indexOf(startMarker);
  const end = routers.indexOf(endMarker, start);
  return routers.slice(start, end);
}

describe("full-app audit round 14: confirmed fixes", () => {
  it("releases stale pending checkout locks in the public pay-link flow", () => {
    const checkout = section("createStripePaymentForToken: publicProcedure", "// ── Bookings");
    expect(checkout).toContain("const existingPendingMarker = inv.activeStripeCheckoutSessionId");
    expect(checkout).toContain("isStalePendingCheckoutMarker(existingPendingMarker, inv.updatedAt)");
    expect(checkout).toContain("eq(invoices.activeStripeCheckoutSessionId, existingPendingMarker)");
    expect(checkout).toContain("const pendingSessionMarker = createPendingCheckoutMarker();");
    expect(checkout).toContain("activeStripeCheckoutSessionId: pendingSessionMarker,");
    expect(checkout).toContain("updatedAt: new Date(),");
    expect(checkout.indexOf("isStalePendingCheckoutMarker(existingPendingMarker, inv.updatedAt)"))
      .toBeLessThan(checkout.indexOf("const pendingSessionMarker = createPendingCheckoutMarker();"));
    expect(checkout).toContain("const stored = await db.update(invoices).set({");
    expect(checkout).toContain("if (!stored[0].affectedRows)");
  });

  it("validates AI draft fields before inserting invoices, contracts, and follow-ups", () => {
    const saveAction = section("saveAction: protectedProcedure", "smartSchedule: protectedProcedure");
    expect(saveAction).toContain("const normalizedAmount = typeof rawAmount === \"number\"");
    expect(saveAction).toContain("if (!Number.isFinite(normalizedAmount) || normalizedAmount < 0 || normalizedAmount > 999999)");
    expect(saveAction).toContain("The AI invoice draft amount is not valid.");
    expect(saveAction).toContain("amount: (invoiceAmountToCents(normalizedAmount) / 100).toFixed(2),");
    expect(saveAction).toContain("const parsed = safeEmail.safeParse(text);");
    expect(saveAction).toContain("The AI draft email address is not valid.");
    expect(saveAction).toContain("${label} is too long for an AI draft.");
    expect(saveAction).not.toContain("parseFloat(String(d.amount");
    expect(saveAction).toContain('draftText(input.data.clientName, "New Client", 255, "Client name")');
    expect(saveAction).toContain('draftText(input.data.title, "AI-Generated Contract Draft", 512, "Title")');
    expect(saveAction).toContain('draftText(input.data.subject, "Follow-up", 512, "Subject")');
  });
});
