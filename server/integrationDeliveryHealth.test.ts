import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildIntegrationDeliveryHealth, type DeliveryHealthInput } from "./integrationDeliveryHealth";

function baseInput(): DeliveryHealthInput {
  return {
    email: { configured: false, sender: null },
    payments: { platformConfigured: false, account: null },
    calendar: null,
    sms: { deliveryReady: false, customerConnected: false, lastSendAt: null },
    push: { deviceCount: 0 },
    webhooks: { activeCount: 0, deliveredCount: 0, pendingCount: 0, terminalCount: 0, lastAttemptAt: null, lastSuccessAt: null, lastError: null },
  };
}

function item(input: DeliveryHealthInput, id: string) {
  const found = buildIntegrationDeliveryHealth(input).find(entry => entry.id === id);
  if (!found) throw new Error(`missing item ${id}`);
  return found;
}

describe("integration delivery health builder", () => {
  it("reports every connector as not configured on a fresh workspace", () => {
    const items = buildIntegrationDeliveryHealth(baseInput());
    expect(items.map(entry => entry.id)).toEqual(["email", "payments", "google_calendar", "sms", "push", "webhooks"]);
    expect(items.every(entry => entry.state === "not_configured")).toBe(true);
  });

  it("marks email ready only when SMTP is configured and names the sender", () => {
    const input = baseInput();
    input.email = { configured: true, sender: "alerts@example.com" };
    expect(item(input, "email")).toMatchObject({ state: "ready", detail: "SMTP is configured for alerts@example.com." });
  });

  it("separates a configured platform key from a connected, charge-enabled Stripe account", () => {
    const input = baseInput();
    input.payments = { platformConfigured: true, account: null };
    expect(item(input, "payments").state).toBe("attention");

    input.payments = { platformConfigured: true, account: { chargesEnabled: false, detailsSubmitted: false, connectedAt: new Date("2026-01-01T00:00:00Z") } };
    expect(item(input, "payments").state).toBe("attention");

    input.payments = { platformConfigured: true, account: { chargesEnabled: true, detailsSubmitted: true, connectedAt: new Date("2026-01-01T00:00:00Z") } };
    expect(item(input, "payments")).toMatchObject({ state: "ready", lastSuccessAt: new Date("2026-01-01T00:00:00Z") });
  });

  it("shows calendar sync state with its last success, last error, and paused reason", () => {
    const input = baseInput();
    const syncedAt = new Date("2026-12-18T08:00:00Z");
    const errorAt = new Date("2026-12-18T09:00:00Z");

    input.calendar = { syncEnabled: true, lastSyncedAt: syncedAt, lastError: null, lastErrorAt: null };
    expect(item(input, "google_calendar")).toMatchObject({ state: "ready", lastSuccessAt: syncedAt });

    input.calendar = { syncEnabled: true, lastSyncedAt: syncedAt, lastError: "Temporary failure", lastErrorAt: errorAt };
    expect(item(input, "google_calendar")).toMatchObject({ state: "attention", detail: "The last sync reported an error. The next hourly run will retry.", lastError: "Temporary failure", lastAttemptAt: errorAt });

    input.calendar = { syncEnabled: false, lastSyncedAt: syncedAt, lastError: "Authorization expired", lastErrorAt: errorAt };
    const paused = item(input, "google_calendar");
    expect(paused.state).toBe("attention");
    expect(paused.detail).toContain("paused");
    expect(paused.lastError).toBe("Authorization expired");
  });

  it("distinguishes live SMS from console-only SMS and keeps the last send time", () => {
    const input = baseInput();
    const sentAt = new Date("2026-12-18T10:00:00Z");
    input.sms = { deliveryReady: false, customerConnected: false, lastSendAt: sentAt };
    expect(item(input, "sms")).toMatchObject({ state: "not_configured", lastAttemptAt: sentAt });

    input.sms = { deliveryReady: true, customerConnected: true, lastSendAt: sentAt };
    expect(item(input, "sms")).toMatchObject({ state: "ready", detail: "SMS sends through your own Twilio account.", lastSuccessAt: sentAt });
  });

  it("counts subscribed push devices", () => {
    const input = baseInput();
    input.push = { deviceCount: 1 };
    expect(item(input, "push")).toMatchObject({ state: "ready", detail: "1 device receives push alerts." });
    input.push = { deviceCount: 3 };
    expect(item(input, "push").detail).toBe("3 devices receive push alerts.");
  });

  it("flags pending retries and terminal webhook failures without claiming delivery", () => {
    const input = baseInput();
    const lastAttemptAt = new Date("2026-12-18T11:00:00Z");
    const lastSuccessAt = new Date("2026-12-18T10:00:00Z");

    input.webhooks = { activeCount: 1, deliveredCount: 2, pendingCount: 0, terminalCount: 0, lastAttemptAt, lastSuccessAt, lastError: null };
    expect(item(input, "webhooks")).toMatchObject({ state: "ready", detail: "2 deliveries accepted. No failures are waiting.", lastSuccessAt });

    input.webhooks = { activeCount: 1, deliveredCount: 2, pendingCount: 1, terminalCount: 0, lastAttemptAt, lastSuccessAt, lastError: "Timed out" };
    expect(item(input, "webhooks")).toMatchObject({ state: "attention", detail: "1 delivery is waiting for a retry.", lastError: "Timed out" });

    input.webhooks = { activeCount: 1, deliveredCount: 2, pendingCount: 0, terminalCount: 2, lastAttemptAt, lastSuccessAt, lastError: "HTTP 500" };
    expect(item(input, "webhooks")).toMatchObject({ state: "attention", lastError: "HTTP 500" });
    expect(item(input, "webhooks").detail).toContain("2 deliveries stopped after repeated failures");
  });
});

describe("integration delivery health route contract", () => {
  it("keeps every delivery-health query owner-scoped and credential-free", () => {
    const source = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
    const start = source.indexOf("deliveryHealth: protectedProcedure.query");
    const end = source.indexOf("prepare: protectedProcedure", start);
    const section = source.slice(start, end);

    expect(section).toContain("eq(googleCalendarTokens.userId, ctx.user.id)");
    expect(section).toContain("eq(stripeAccounts.userId, ctx.user.id)");
    expect(section).toContain("eq(smsSends.userId, ctx.user.id)");
    expect(section).toContain("eq(pushSubscriptions.userId, ctx.user.id)");
    expect(section).toContain("eq(workflowWebhooks.userId, ctx.user.id)");
    expect(section).toContain("eq(workflowWebhookDeliveries.userId, ctx.user.id)");
    expect(section).toContain("customerTwilioStatus(db, ctx.user.id)");
    expect(section).not.toContain("twilioAuthTokenCiphertext");
    expect(section).not.toContain("accessToken");
    expect(section).not.toContain(".mutation(");
  });

  it("renders the delivery health section in the Integration Hub", () => {
    const hub = readFileSync(resolve(process.cwd(), "client/src/pages/IntegrationHub.tsx"), "utf8");
    expect(hub).toContain("trpc.integrations.deliveryHealth.useQuery()");
    expect(hub).toContain("Delivery health");
    expect(hub).toContain("never sends, retries, or changes provider state");
    expect(hub).toContain("<DeliveryHealthCard />");
  });
});
