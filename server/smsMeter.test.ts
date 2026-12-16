import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  SMS_INCLUDED_MONTHLY,
  VOICE_LINE_MINUTES,
  smsIncludedFor,
} from "../shared/plans";
import { decideSmsAllowance, smsUpgradeMessage } from "./_core/smsMeter";

const source = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("SMS customer-funding safety gate", () => {
  it("has zero included provider usage on every plan", () => {
    expect(SMS_INCLUDED_MONTHLY.free).toBe(0);
    expect(SMS_INCLUDED_MONTHLY.starter).toBe(0);
    expect(SMS_INCLUDED_MONTHLY.pro).toBe(0);
    expect(SMS_INCLUDED_MONTHLY.agency).toBe(0);
  });

  it("smsIncludedFor always falls back to zero, never to provider-paid usage", () => {
    expect(smsIncludedFor(null)).toBe(0);
    expect(smsIncludedFor(undefined)).toBe(0);
    expect(smsIncludedFor("nonexistent")).toBe(0);
    expect(smsIncludedFor("PRO")).toBe(0);
    expect(smsIncludedFor("Agency")).toBe(0);
  });

  it("allowance decision is a strict `<` boundary", () => {
    expect(decideSmsAllowance(0, 50).allowed).toBe(true);
    expect(decideSmsAllowance(49, 50).allowed).toBe(true);
    expect(decideSmsAllowance(50, 50).allowed).toBe(false); // cap reached = refuse, never over-deliver
    expect(decideSmsAllowance(5000, 2000).allowed).toBe(false);
  });

  it("refusal messages require customer funding", () => {
    const message = smsUpgradeMessage(0);
    expect(message).toContain("Connect your own Twilio account");
    expect(message).toContain("prepaid communications credit");
    expect(message).toContain("Settings → Billing");
  });

  it("SMS and voice are never provider-funded by the subscription", () => {
    expect(VOICE_LINE_MINUTES.pro).toBe(0);
    expect(SMS_INCLUDED_MONTHLY.pro).toBe(0);
  });

  it("contract: every platform-cost SMS call site is metered; only the login-code path is exempt", () => {
    const routers = source("./routers.ts");
    const jobs = source("./backgroundJobs.ts");
    // The only raw sendSms in routers is the SMS login code (security, never allowance-gated)
    const rawRouters = routers.match(/await sendSms\(\{/g) ?? [];
    expect(rawRouters.length).toBe(1);
    // The metered wrapper covers booking confirmations, invites, resends, and test sends
    const meteredRouters = routers.match(/sendMeteredSms\(db,/g) ?? [];
    expect(meteredRouters.length).toBe(4);
    // Reminders and check-ins in the background jobs are metered against the booking owner
    const meteredJobs = jobs.match(/sendMeteredSms\(db, booking\.userId,/g) ?? [];
    expect(meteredJobs.length).toBe(2);
    expect(jobs.includes("sendMeteredSms")).toBe(true);
  });

  it("contract: refusal is cost-based — console mode is never refused, never metered", () => {
    const meter = source("./_core/smsMeter.ts");
    const fn = meter.slice(meter.indexOf("export async function sendMeteredSms"));
    // configured check runs FIRST; unconfigured returns before any refusal or insert
    const configuredIdx = fn.indexOf("getSmsDeliveryStatus()");
    const refuseIdx = fn.indexOf("decideSmsAllowance", fn.indexOf("if (!configured) {"));
    const insertIdx = fn.indexOf("db.insert(smsSends)", refuseIdx);
    expect(configuredIdx).toBeGreaterThan(-1);
    expect(configuredIdx).toBeLessThan(refuseIdx);
    expect(refuseIdx).toBeLessThan(insertIdx);
    // the unconfigured branch returns before any refusal or insert
    const consoleBranch = fn.indexOf("if (!configured) {");
    const consoleReturn = fn.indexOf("return {", consoleBranch);
    expect(consoleBranch).toBeGreaterThan(-1);
    expect(consoleReturn).toBeGreaterThan(consoleBranch);
    expect(consoleReturn).toBeLessThan(refuseIdx);
  });

  it("contract: refused sends never reach Twilio and are never recorded", () => {
    const meter = source("./_core/smsMeter.ts");
    const fn = meter.slice(meter.indexOf("export async function sendMeteredSms"));
    // The prepaid refusal branch returns before any transport call; no bill or
    // console-mode success is possible while managed pricing is unconfigured.
    const prepaidStart = fn.indexOf('if (wallet?.fundingMode === "prepaid")');
    const configuredStart = fn.indexOf("const { configured } = getSmsDeliveryStatus()", prepaidStart);
    expect(prepaidStart).toBeGreaterThan(-1);
    expect(configuredStart).toBeGreaterThan(prepaidStart);
    expect(fn.slice(prepaidStart, configuredStart)).not.toContain("await sendSms");
    expect(fn).toContain("smsUpgradeMessage(overview.smsIncluded)");
  });

  it("contract: only ACCEPTED sends are metered — a Twilio rejection leaves no row", () => {
    const meter = source("./_core/smsMeter.ts");
    const fn = meter.slice(meter.indexOf("export async function sendMeteredSms"));
    const rejectIdx = fn.indexOf("wasSmsAcceptedByConfiguredTwilio(result)");
    const insertIdx = fn.indexOf("db.insert(smsSends)");
    expect(rejectIdx).toBeGreaterThan(-1);
    expect(rejectIdx).toBeLessThan(insertIdx);
    // the rejection branch returns without inserting
    const rejectReturn = fn.indexOf("allowanceExceeded: false, ...overview };", rejectIdx);
    expect(rejectReturn).toBeGreaterThan(rejectIdx);
    expect(rejectReturn).toBeLessThan(insertIdx);
  });

  it("contract: an accepted send records exactly one row of userId + kind — nothing else", () => {
    const meter = source("./_core/smsMeter.ts");
    const insertLine = meter.match(/db\.insert\(smsSends\)\.values\(\{[^}]*\}\)/);
    expect(insertLine).toBeTruthy();
    expect(insertLine![0]).toContain("userId");
    expect(insertLine![0]).toContain("kind");
    expect(insertLine![0]).not.toMatch(/body|to:|phone/i);
  });

  it("contract: the allowance resets on the UTC calendar month boundary", () => {
    const meter = source("./_core/smsMeter.ts");
    expect(meter).toContain("setUTCDate(1)");
    expect(meter).toContain("setUTCHours(0, 0, 0, 0)");
  });

  it("contract: SMS login codes are the one exemption and never touch the meter", () => {
    const smsLogin = source("./_core/smsLogin.ts");
    expect(smsLogin).not.toContain("sendMeteredSms");
    expect(smsLogin).not.toContain("smsSends");
  });

  it("contract: smsSends table stores no message bodies or recipient numbers (privacy)", () => {
    const schema = source("../drizzle/schema.ts");
    const tableMatch = schema.match(/export const smsSends = mysqlTable\("smsSends", \{[^}]*\}/);
    expect(tableMatch).toBeTruthy();
    expect(tableMatch![0]).toContain("kind");
    expect(tableMatch![0]).not.toMatch(/body|recipient|phone|content/i);
  });
});
