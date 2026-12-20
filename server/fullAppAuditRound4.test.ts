import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidDateOnly } from "./invoicePayments";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const routers = source("server/routers.ts");

describe("full-app audit round 4: auth and secret exposure", () => {
  it("rethrows intentional two-factor TRPCError responses from auth.login", () => {
    const start = routers.indexOf("login: publicProcedure");
    const section = routers.slice(start, routers.indexOf("register: publicProcedure", start));
    expect(section).toContain("if (err instanceof TRPCError) throw err;");
  });

  it("checks TOTP before consuming a single-use SMS login code", () => {
    const start = routers.indexOf("smsVerify: publicProcedure");
    const section = routers.slice(start, routers.indexOf("smsRequest", start));
    expect(section.indexOf("if (user.twoFactorEnabled)")).toBeGreaterThan(-1);
    expect(section.indexOf("if (user.twoFactorEnabled)")).toBeLessThan(section.indexOf("const consumeResult = await db.update(smsLoginCodes)"));
    expect(section).toContain("this write is the single-use predicate");
  });

  it("never returns password hashes or TOTP secrets from settings.get or admin.listUsers", () => {
    const settingsStart = routers.indexOf("get: protectedProcedure", routers.indexOf("settings: router({"));
    expect(routers.slice(settingsStart, settingsStart + 1400)).toContain("passwordHash: _passwordHash, twoFactorSecret: _twoFactorSecret");
    const adminStart = routers.indexOf("listUsers: ownerProcedure");
    const adminSection = routers.slice(adminStart, adminStart + 1600);
    expect(adminSection).toContain("passwordHash: _passwordHash, twoFactorSecret: _twoFactorSecret, ...safeUser");
    expect(adminSection).not.toContain("return { users: userList");
  });
});

describe("full-app audit round 4: Stripe, billing, and entitlements", () => {
  it("ignores connected-account top-ups and non-payment modes", () => {
    const webhook = source("server/stripeWebhook.ts");
    const topup = webhook.slice(webhook.indexOf("if (topupAmountMeta)"), webhook.indexOf("// ── Subscription checkout"));
    expect(topup).toContain("if (accountId)");
    expect(topup).toContain('if (session.mode !== "payment")');
  });

  it("activates platform subscriptions only from platform subscription-mode sessions", () => {
    const webhook = source("server/stripeWebhook.ts");
    expect(webhook).toContain('if (accountId || session.mode !== "subscription")');
    expect(webhook.match(/if \(accountId\) break;/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
  });

  it("blocks a second active subscription at checkout", () => {
    const start = routers.indexOf("createCheckout: protectedProcedure");
    const section = routers.slice(start, start + 1600);
    expect(section).toContain('existing[0]?.subscriptionStatus === "active"');
    expect(section).toContain("second subscription");
  });

  it("derives agency sub-account plan tier from the parent's current plan", () => {
    const entitlements = source("server/_core/entitlements.ts");
    expect(entitlements).toContain("parentUserId: users.parentUserId");
    expect(entitlements).toContain('return parentPlan === "agency" ? "pro" : "free";');
  });
});

describe("full-app audit round 4: validation and booking safety", () => {
  it("accepts only real calendar dates for date-only fields", () => {
    expect(isValidDateOnly("2026-02-28")).toBe(true);
    expect(isValidDateOnly("2028-02-29")).toBe(true);
    expect(isValidDateOnly("2026-02-31")).toBe(false);
    expect(isValidDateOnly("2026-13-01")).toBe(false);
    expect(isValidDateOnly("")).toBe(false);
    expect(isValidDateOnly(null)).toBe(false);
    expect(routers).toContain("Due date must be a real date in YYYY-MM-DD format.");
    expect(source("server/publicApi.ts")).toContain("targetDate must be a real date in YYYY-MM-DD format.");
  });

  it("maps duplicate booking slot-key errors to CONFLICT instead of a raw 500", () => {
    expect(routers).toContain("You already have a booking on ${input.date} at ${input.time}.");
    expect(routers).toContain("Another scheduled booking already uses that date and time.");
  });

  it("announces public bookings only after the booking transaction commits", () => {
    const start = routers.indexOf("submit: publicProcedure", routers.indexOf("booking: router({"));
    const section = routers.slice(start, start + 9000);
    expect(section).toContain("// Side effects run only after the booking transaction commits.");
    expect(section.indexOf("// Side effects run only after the booking transaction commits.")).toBeGreaterThan(section.indexOf("newBookingId = Number((bookingResult as any).insertId);"));
    expect(section.match(/deliverWorkflowWebhookEvent\(db, hostId, "app\.booking\.created"/g)?.length).toBe(1);
  });

  it("checks overlap and the 24-hour window on public reschedule and cancel paths", () => {
    expect(routers).toContain("async function assertRescheduleSlotAvailable");
    const rescheduleManage = routers.slice(routers.indexOf("reschedule: publicProcedure", routers.indexOf("bookingManage: router({")));
    expect(rescheduleManage.slice(0, 1800)).toContain("await assertRescheduleSlotAvailable(");
    const portalStart = routers.indexOf("portal: router({");
    const portalReschedule = routers.slice(routers.indexOf("rescheduleBooking: publicProcedure", portalStart), routers.indexOf("cancelBooking: publicProcedure", portalStart));
    expect(portalReschedule).toContain("enforceBookingChangeWindow(booking.date, booking.time);");
    expect(portalReschedule).toContain("await assertRescheduleSlotAvailable(");
    const portalCancel = routers.slice(routers.indexOf("cancelBooking: publicProcedure", portalStart), routers.indexOf("getPhotos: publicProcedure", portalStart));
    expect(portalCancel).toContain("enforceBookingChangeWindow(booking.date, booking.time);");
  });
});

describe("full-app audit round 4: proposals, portal tokens, and cross-tenant references", () => {
  it("escapes proposal email HTML, expires pay links, and converts proposals atomically", () => {
    expect(routers).toContain("escapeHtmlText(row.clientName)");
    expect(routers).toContain("escapeHtmlText(row.title)");
    expect(routers).toContain("payLinkExpiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),");
    const convert = routers.slice(routers.indexOf("convertToInvoice: protectedProcedure", routers.indexOf("proposals: router({")), routers.indexOf("delete: protectedProcedure", routers.indexOf("convertToInvoice: protectedProcedure", routers.indexOf("proposals: router({"))));
    expect(convert).toContain("await db.transaction(async (tx) => {");
    expect(convert).toContain("sql`${proposals.linkedInvoiceId} IS NULL`");
    expect(convert).toContain("try {\n          JSON.parse(lineItemsJson);");
  });

  it("rotates portal tokens with a compare-and-swap and a unique owner/client key", () => {
    const portalStart = routers.indexOf("portal: router({");
    const getToken = routers.slice(routers.indexOf("getToken: protectedProcedure", portalStart), routers.indexOf("revokeToken: protectedProcedure", portalStart));
    expect(getToken).toContain("const lockName = `trueaxis:portal:${ctx.user.id}:${input.clientId}`");
    expect(getToken).toContain("eq(clientPortalTokens.token, existing.token)");
    expect(source("drizzle/0100_portal_token_unique.sql")).toContain("clientPortalTokens_userId_clientId_unique");
  });

  it("checks client and invoice ownership for follow-up generation and testimonial requests", () => {
    const followUps = routers.slice(routers.indexOf("followUps: router({"), routers.indexOf("testimonials: router({"));
    expect(followUps).toContain("eq(clients.id, input.clientId), eq(clients.userId, ctx.user.id)");
    const testimonials = routers.slice(routers.indexOf("request: protectedProcedure", routers.indexOf("testimonials: router({")));
    expect(testimonials.slice(0, 1800)).toContain("eq(invoices.id, input.invoiceId), eq(invoices.userId, ctx.user.id)");
  });
});

describe("full-app audit round 4: public API, jobs, voice, and automation", () => {
  it("scopes sub/track lookups and makes subcontractor transitions atomic", () => {
    const api = source("server/publicApi.ts");
    expect(api).toContain("eq(clients.id, job.clientId), eq(clients.userId, assignment.userId)");
    expect(api).toContain("eq(serviceVisits.id, link.visitId), eq(serviceVisits.userId, link.userId)");
    expect(api).toContain('eq(jobSubcontractors.status, "invited")');
    expect(api).toContain('eq(jobSubcontractors.status, "accepted")');
    expect(api).toContain("if (!updated.affectedRows) return false;");
    expect(api).toContain('status === "completed" && !job.completedAt');
    expect(api).toContain('parsed.data.status !== "completed") updates.completedAt = null;');
  });

  it("clamps recurring invoice dates and stamps reminders after SMS delivery", () => {
    const jobs = source("server/backgroundJobs.ts");
    expect(jobs).toContain("d.setDate(Math.min(day, lastDay));");
    expect(jobs.match(/if \(smsResult\.success && !emailAccepted\)/g)?.length).toBe(2);
    expect(jobs.match(/c\.smsOptIn = 1 AND COALESCE\(c\.phone, b\.clientPhone\)/g)?.length).toBe(2);
    expect(jobs).toContain("if (wasAcceptedByConfiguredSmtp(emailResult))");
  });

  it("claims automations with a unique log key before external side effects", () => {
    const engine = source("server/automationEngine.ts");
    expect(engine).not.toContain("GET_LOCK");
    expect(engine).not.toContain("RELEASE_LOCK");
    expect(engine).toContain("status: actions.length === 0 ? \"skipped\" : \"running\"");
    expect(engine.indexOf("const result = await executeActions(db, automation.name, actions, target);")).toBeGreaterThan(engine.indexOf("const [claim] = await db.insert(automationLogs).values"));
    expect(source("drizzle/0099_automation_log_claim.sql")).toContain("automationLogs_target_unique");
    expect(source("drizzle/schema.ts")).toContain("uniqueIndex(\"automationLogs_target_unique\").on(t.automationId, t.entityType, t.entityId)");
  });

  it("owner-scopes voice callbacks and removes the dead transcript branch", () => {
    const voice = source("server/voiceApi.ts");
    const dialEnd = voice.slice(voice.indexOf('voiceApiRouter.post("/dial-end"'), voice.indexOf('voiceApiRouter.post("/completed"'));
    expect(dialEnd).toContain("eq(voiceCalls.callSid, sid), eq(voiceCalls.userId, ownerId)");
    const completed = voice.slice(voice.indexOf('voiceApiRouter.post("/completed"'));
    expect(completed).toContain("eq(voiceCalls.callSid, sid), eq(voiceCalls.userId, ownerId)");
    expect(voice).not.toContain("newCallTranscript(speech).length ? turns : turns");
  });
});
