import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { followUps, users } from "../drizzle/schema";

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), invokeLLM: vi.fn() }));

vi.mock("./db", () => ({ getDb: mocks.getDb }));
vi.mock("./_core/llm", () => ({ invokeLLM: mocks.invokeLLM }));
vi.mock("./auth", () => ({
  registerUser: vi.fn(),
  loginUser: vi.fn(),
  createSessionToken: vi.fn(async () => "local-session-token"),
  recordSession: vi.fn(async () => undefined),
  revokeSession: vi.fn(),
  hashPassword: vi.fn(async () => "local-password-hash"),
  verifyPassword: vi.fn(),
}));

import { appRouter } from "./routers";

const ROOT = resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.tsx$/.test(name)) out.push(full);
  }
  return out;
}

function makeContext(): TrpcContext {
  return {
    user: {
      id: 101,
      openId: "email:owner@example.test",
      name: "Disposable Owner",
      email: "owner@example.test",
      loginMethod: "password",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { cookie: vi.fn(), clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

function makeFollowUpDb() {
  const inserts: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const select = vi.fn(() => {
    let table: unknown = null;
    const builder: Record<string, unknown> = {};
    builder.from = vi.fn((next: unknown) => { table = next; return builder; });
    builder.where = vi.fn(() => builder);
    builder.limit = vi.fn(async () => (table === users ? [{ name: "Preview Owner", businessName: "TrueAxis Demo Co" }] : []));
    return builder;
  });
  const insert = vi.fn((table: unknown) => ({
    values: vi.fn(async (values: Record<string, unknown>) => {
      inserts.push({ table, values });
      return [{ insertId: 88 }];
    }),
  }));
  return { db: { select, insert }, inserts };
}

describe("single main landmark and skip link", () => {
  it("keeps <main> in App.tsx only, so pages cannot nest landmarks or duplicate main-content ids", () => {
    const offenders = sourceFiles(resolve(ROOT, "client/src"))
      .filter(file => /<main[\s>]/.test(readFileSync(file, "utf8")))
      .map(file => file.replace(ROOT + "/", ""));
    expect(offenders).toEqual(["client/src/App.tsx"]);
  });

  it("ships exactly one skip link and one #main-content target", () => {
    const app = read("client/src/App.tsx");
    expect((app.match(/id="main-content"/g) || []).length).toBe(1);
    expect((app.match(/^\s*Skip to main content\s*$/gm) || []).length).toBe(1);
    expect((app.match(/href="#main-content"/g) || []).length).toBe(1);
    for (const rel of [
      "client/src/pages/Dashboard.tsx",
      "client/src/pages/Home.tsx",
      "client/src/pages/Admin.tsx",
      "client/src/pages/Billing.tsx",
      "client/src/pages/BookingPage.tsx",
      "client/src/pages/CheckoutSuccess.tsx",
    ]) {
      const src = read(rel);
      expect(src, rel).not.toContain("Skip to main content");
      expect(src, rel).not.toContain('id="main-content"');
    }
  });
});

describe("notification bell rows open their linked panel", () => {
  const dashboard = read("client/src/pages/Dashboard.tsx");

  it("renders each notification text as a button that follows its link", () => {
    expect(dashboard).toContain("aria-label={`Open notification: ${n.title}`}");
    expect(dashboard).toContain("n.link?.match(/[?&]panel=([^&]+)/)?.[1]");
    expect(dashboard).toContain("setActiveWithScroll(decodeURIComponent(targetPanel) as ActivePanel)");
    expect(dashboard).toContain("setShowNotifications(false);");
  });
});

describe("honest copy and AI fallback reporting", () => {
  it("does not claim a reset link reached a notification inbox", () => {
    const page = read("client/src/pages/ForgotPassword.tsx");
    expect(page).not.toContain("notification inbox");
    expect(page).toContain("Check your email");
    expect(page).toContain("If no email arrives, email delivery may not be set up yet");
  });

  it("reports when a follow-up came from the standard template instead of AI", () => {
    const panel = read("client/src/pages/dashboard/FollowUpsPanel.tsx");
    expect(panel).toContain('if (data.generatedBy === "ai") toast.success("AI follow-up email generated!")');
    expect(panel).toContain("a standard follow-up template was created");
    expect(panel).not.toContain("Hi {previewFollowUp.clientName},");
  });

  it("does not hardcode the smart schedule suggestion count in the toast", () => {
    const panel = read("client/src/pages/dashboard/SchedulingPanel.tsx");
    expect(panel).not.toContain("AI found 3 optimal time slots!");
    expect(panel).toContain("optimal time slot${data.suggestions.length === 1");
  });
});

describe("followUps.generate response", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the client details and marks a template fallback when AI is unavailable", async () => {
    mocks.invokeLLM.mockRejectedValueOnce(new Error("AI is not configured"));
    const fake = makeFollowUpDb();
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext());

    const result = await caller.followUps.generate({
      clientName: "Acme Studio",
      clientEmail: "billing@acme.test",
      service: "Website redesign",
      tone: "friendly",
    });

    expect(result.generatedBy).toBe("template");
    expect(result.clientName).toBe("Acme Studio");
    expect(result.clientEmail).toBe("billing@acme.test");
    expect(result.status).toBe("draft");
    expect(result.subject).toBe("Checking in — Acme Studio");
    expect(result.body.startsWith("Hi Acme Studio,")).toBe(true);
    const row = fake.inserts.find(entry => entry.table === followUps);
    expect(row?.values).toMatchObject({ clientName: "Acme Studio", clientEmail: "billing@acme.test", status: "draft" });
  });

  it("marks the result as AI-generated only when the model returns usable JSON", async () => {
    mocks.invokeLLM.mockResolvedValueOnce({
      choices: [{ message: { content: JSON.stringify({ subject: "Great to see your progress", body: "Hi Acme Studio,\n\nWonderful work this month!" }) } }],
    });
    const fake = makeFollowUpDb();
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext());

    const result = await caller.followUps.generate({ clientName: "Acme Studio", clientEmail: "billing@acme.test", tone: "professional" });

    expect(result.generatedBy).toBe("ai");
    expect(result.subject).toBe("Great to see your progress");
    expect(result.body).toContain("Wonderful work this month!");
  });
});
