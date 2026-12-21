import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  SMS_INCLUDED_MONTHLY,
  VOICE_LINE_MINUTES,
  smsIncludedFor,
} from "../shared/plans";
import { decidePrepaidSmsCharge, decideSmsAllowance, prepaidSmsPriceCents, smsUpgradeMessage } from "./_core/smsMeter";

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
    const campaignSender = source("./campaignSender.ts");
    // The only raw sendSms in routers is the SMS login code (security, never allowance-gated)
    const rawRouters = routers.match(/await sendSms\(\{/g) ?? [];
    expect(rawRouters.length).toBe(1);
    // The metered wrapper covers booking confirmations, invites, resends, test sends, and marketing campaigns
    const meteredRouters = (routers.match(/sendMeteredSms\(db,/g) ?? []).length + (campaignSender.match(/sendMeteredSms\(db,/g) ?? []).length;
    expect(meteredRouters).toBe(5);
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

  it("prepaid price defaults to 3 cents and accepts a positive env override", () => {
    expect(prepaidSmsPriceCents({} as NodeJS.ProcessEnv)).toBe(3);
    expect(prepaidSmsPriceCents({ SMS_PREPAID_PRICE_CENTS: "5" } as NodeJS.ProcessEnv)).toBe(5);
    expect(prepaidSmsPriceCents({ SMS_PREPAID_PRICE_CENTS: "0" } as NodeJS.ProcessEnv)).toBe(3);
    expect(prepaidSmsPriceCents({ SMS_PREPAID_PRICE_CENTS: "abc" } as NodeJS.ProcessEnv)).toBe(3);
  });

  it("prepaid charge decision requires balance and respects the monthly cap", () => {
    expect(decidePrepaidSmsCharge({ balanceCents: 300, priceCents: 3, monthToDateCents: 0, monthlyCapCents: 2500 })).toEqual({ allowed: true });
    expect(decidePrepaidSmsCharge({ balanceCents: 2, priceCents: 3, monthToDateCents: 0, monthlyCapCents: 2500 })).toEqual({ allowed: false, reason: "insufficient_balance" });
    expect(decidePrepaidSmsCharge({ balanceCents: 1000, priceCents: 3, monthToDateCents: 2500, monthlyCapCents: 2500 })).toEqual({ allowed: false, reason: "monthly_cap" });
    expect(decidePrepaidSmsCharge({ balanceCents: 1000, priceCents: 3, monthToDateCents: 2497, monthlyCapCents: 2500 })).toEqual({ allowed: true });
    expect(decidePrepaidSmsCharge({ balanceCents: 1000, priceCents: 0, monthToDateCents: 0, monthlyCapCents: 2500 })).toEqual({ allowed: false, reason: "insufficient_balance" });
  });

  it("contract: console mode is checked before any prepaid charge, so console sends never debit a wallet", () => {
    const meter = source("./_core/smsMeter.ts");
    const fn = meter.slice(meter.indexOf("export async function sendMeteredSms"));
    const configuredIdx = fn.indexOf("const { configured } = getSmsDeliveryStatus()");
    const prepaidStart = fn.indexOf('if (wallet?.fundingMode === "prepaid")');
    expect(configuredIdx).toBeGreaterThan(-1);
    expect(prepaidStart).toBeGreaterThan(configuredIdx);
    // The console branch returns before the prepaid branch.
    const consoleBranch = fn.indexOf("if (!configured) {", configuredIdx);
    const consoleReturn = fn.indexOf("return {", consoleBranch);
    expect(consoleBranch).toBeGreaterThan(configuredIdx);
    expect(consoleReturn).toBeGreaterThan(consoleBranch);
    expect(consoleReturn).toBeLessThan(prepaidStart);
  });

  it("contract: prepaid credit is reserved under a row lock before any provider call", () => {
    const meter = source("./_core/smsMeter.ts");
    const fn = meter.slice(meter.indexOf("export async function sendMeteredSms"));
    const prepaidStart = fn.indexOf('if (wallet?.fundingMode === "prepaid")');
    const prepaid = fn.slice(prepaidStart);
    const reserveIdx = prepaid.indexOf("db.transaction");
    const lockIdx = prepaid.indexOf('.for("update")');
    const decisionIdx = prepaid.indexOf("decidePrepaidSmsCharge(");
    const debitIdx = prepaid.indexOf("balanceCents: sql");
    const sendIdx = prepaid.indexOf("const result = await sendSms(payload)");
    expect(reserveIdx).toBeGreaterThan(-1);
    expect(lockIdx).toBeGreaterThan(reserveIdx);
    expect(decisionIdx).toBeGreaterThan(lockIdx);
    expect(debitIdx).toBeGreaterThan(decisionIdx);
    expect(sendIdx).toBeGreaterThan(debitIdx);
    // A refused reservation returns before any provider call.
    const refusedIdx = prepaid.indexOf("if (!reserved) {");
    expect(refusedIdx).toBeGreaterThan(-1);
    expect(refusedIdx).toBeLessThan(sendIdx);
    expect(prepaid).toContain("smsUpgradeMessage(overview.smsIncluded)");
  });

  it("contract: only ACCEPTED sends are metered — a Twilio rejection leaves no row and returns prepaid credit", () => {
    const meter = source("./_core/smsMeter.ts");
    const fn = meter.slice(meter.indexOf("export async function sendMeteredSms"));
    // Included-plan path: rejection is checked before the smsSends insert.
    const includedPath = fn.slice(fn.indexOf("if (!decideSmsAllowance("));
    const rejectIdx = includedPath.indexOf("wasSmsAcceptedByConfiguredTwilio(result)");
    const insertIdx = includedPath.indexOf("db.insert(smsSends)");
    expect(rejectIdx).toBeGreaterThan(-1);
    expect(insertIdx).toBeGreaterThan(rejectIdx);
    const rejectReturn = includedPath.indexOf("allowanceExceeded: false, ...overview };", rejectIdx);
    expect(rejectReturn).toBeGreaterThan(rejectIdx);
    expect(rejectReturn).toBeLessThan(insertIdx);
    // Prepaid path: a rejection returns the reserved credit before any meter row.
    const prepaid = fn.slice(fn.indexOf('if (wallet?.fundingMode === "prepaid")'));
    const prepaidReject = prepaid.indexOf("wasSmsAcceptedByConfiguredTwilio(result)");
    const refundIdx = prepaid.indexOf("communicationWallets.balanceCents} + ${priceCents}", prepaidReject);
    const prepaidInsert = prepaid.indexOf("db.insert(smsSends)", prepaidReject);
    expect(prepaidReject).toBeGreaterThan(-1);
    expect(refundIdx).toBeGreaterThan(prepaidReject);
    expect(prepaidInsert).toBeGreaterThan(refundIdx);
    expect(prepaid).toContain('fundingMode: "prepaid", chargeCents: priceCents');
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
