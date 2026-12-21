import { asyncRoute } from "./_core/asyncRoute";
/* TrueAxis HQ — Public REST API v1
 * Owner-generated API keys (see the Developer API panel) unlock read/write
 * access at /api/v1 for Zapier, custom scripts, and third-party integrations.
 *
 * Design rules:
 * - Every request authenticates with `Authorization: Bearer tah_live_...`.
 *   Keys are stored as SHA-256 hashes; revoked keys fail closed.
 * - Every query is owner-scoped by the key's user — no endpoint can read or
 *   write another tenant's data.
 * - A per-key in-memory rate limit (600 req/min) backs up the global /api
 *   limiter so one noisy integration can't degrade the app.
 * - Responses are stable JSON: { data } on success, { error: { code, message } }
 *   on failure, with X-RateLimit-* headers on every authenticated call.
 */
import { Router, type Request, type Response, type NextFunction } from "express";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull, like, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "./db";
import { userApiKeys, clients, jobs, invoices, invoicePayments, proposals, serviceVisits, serviceVisitTrackLinks, users, jobSubcontractors, jobSubcontractorNotes, jobActivities, customerAssets, assetServiceRequests, auditLogs } from "../drizzle/schema";
import { sendPushToUser } from "./_core/push";
import { invoiceAmountToCents, isValidDateOnly, summarizeInvoiceWithStatus, validatePaymentAmount, validateReceivedAt } from "./invoicePayments";
import { deliverWorkflowWebhookEvent } from "./workflowWebhookDelivery";

export const publicApiRouter = Router();

// ── Key format & hashing ──────────────────────────────────────────────────────
// Keys are issued by the apiKeys tRPC router (Settings > API Keys):
//   sk_live_<48 hex>   — hashed with SHA-256, stored in userApiKeys.
export const API_KEY_PREFIX = "sk_live_";
export const hashApiKey = (key: string): string => createHash("sha256").update(key).digest("hex");

// ── Per-key rate limiting (in-memory sliding window) ──────────────────────────
const RATE_LIMIT_MAX = 600;
const RATE_LIMIT_WINDOW_MS = 60_000;
const keyHits = new Map<string, number[]>();
const pruneKeyHits = (mapKey: string, now: number) => {
  const hits = (keyHits.get(mapKey) ?? []).filter(t => now - t < RATE_LIMIT_WINDOW_MS);
  if (hits.length) keyHits.set(mapKey, hits); else keyHits.delete(mapKey);
  return hits;
};

// ── Auth middleware ───────────────────────────────────────────────────────────
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      apiKeyUserId?: number;
      apiKeyId?: number;
    }
  }
}

export async function authenticateKey(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (!token) {
    res.status(401).json({ error: { code: "missing_api_key", message: "Provide an API key: Authorization: Bearer sk_live_..." } });
    return;
  }
  if (!token.startsWith(API_KEY_PREFIX) || token.length !== API_KEY_PREFIX.length + 48) {
    res.status(401).json({ error: { code: "invalid_api_key", message: "This API key is malformed. Create a new key in Settings > API Keys." } });
    return;
  }
  try {
    const db = await getDb();
    if (!db) throw new Error("db unavailable");
    const [record] = await db.select().from(userApiKeys).where(and(eq(userApiKeys.keyHash, hashApiKey(token)), eq(userApiKeys.active, true))).limit(1);
    // Expired keys fail closed the same way revoked ones do.
    // Constant-time comparison on the re-derived hash prevents hash-lookup side channels.
    const expected = Buffer.from(record?.keyHash ?? "", "hex");
    const actual = Buffer.from(hashApiKey(token), "hex");
    if (!record || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      res.status(401).json({ error: { code: "invalid_api_key", message: "This API key is invalid or has been revoked. Create a new key in Settings > API Keys." } });
      return;
    }
    if (record.expiresAt && record.expiresAt.getTime() < Date.now()) {
      res.status(401).json({ error: { code: "expired_api_key", message: "This API key has expired. Create a new key in Settings > API Keys." } });
      return;
    }
    req.apiKeyUserId = record.userId;
    req.apiKeyId = record.id;

    const now = Date.now();
    const hits = pruneKeyHits(`k${record.id}`, now);
    hits.push(now);
    keyHits.set(`k${record.id}`, hits);
    res.setHeader("X-RateLimit-Limit", String(RATE_LIMIT_MAX));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, RATE_LIMIT_MAX - hits.length)));
    if (hits.length > RATE_LIMIT_MAX) {
      res.status(429).json({ error: { code: "rate_limited", message: "API rate limit exceeded (600 requests/minute). Retry shortly." } });
      return;
    }
    // Fire-and-forget usage stamp; failures must never block the request.
    db.update(userApiKeys).set({ lastUsedAt: new Date() }).where(eq(userApiKeys.id, record.id)).catch(() => {});
    next();
  } catch {
    res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable. Try again shortly." } });
  }
}

publicApiRouter.use(authenticateKey);

// ── Helpers ──────────────────────────────────────────────────────────────────
const parsePagination = (req: Request) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  return { limit, offset };
};
const sendList = async (res: Response, rows: unknown[], total: number, limit: number, offset: number) => {
  res.json({ data: rows, meta: { total, limit, offset } });
};
const bodyError = (result: { error: z.ZodError }) => {
  const issue = result.error.issues[0];
  return `${issue.path.join(".") || "body"}: ${issue.message}`;
};

// ── Endpoints ─────────────────────────────────────────────────────────────────
publicApiRouter.get("/me", asyncRoute(async (req: Request, res: Response) => {
  res.json({ data: { authenticated: true, keyId: req.apiKeyId, scope: "read_write", apiVersion: "v1" } });
}));

publicApiRouter.get("/clients", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const { limit, offset } = parsePagination(req);
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const scope = and(eq(clients.userId, req.apiKeyUserId!), search ? like(clients.name, `%${search}%`) : undefined);
  const [rows, [{ count }]] = await Promise.all([
    db.select({ id: clients.id, name: clients.name, email: clients.email, phone: clients.phone, service: clients.service, status: clients.status, createdAt: clients.createdAt })
      .from(clients).where(scope).orderBy(desc(clients.createdAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`COUNT(*)` }).from(clients).where(scope),
  ]);
  await sendList(res, rows, Number(count), limit, offset);
}));

const createClientSchema = z.object({
  name: z.string().trim().min(1).max(255),
  email: z.string().trim().email("Invalid email address").max(320).optional(),
  phone: z.string().trim().max(32).optional(),
  service: z.string().trim().max(255).optional(),
});

publicApiRouter.post("/clients", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const parsed = createClientSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "invalid_request", message: bodyError(parsed) } }); return; }
  const initials = parsed.data.name.split(/\s+/).map(part => part[0]?.toUpperCase() ?? "").slice(0, 2).join("") || "?";
  let created: { insertId: number | bigint };
  try {
    [created] = await db.insert(clients).values({ userId: req.apiKeyUserId!, name: parsed.data.name, email: parsed.data.email || null, phone: parsed.data.phone || null, service: parsed.data.service || null, avatarInitials: initials });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : undefined;
    const message = error instanceof Error ? error.message : String(error);
    if (code === "ER_DUP_ENTRY" || message.includes("clients_user_email_unique_idx") || message.includes("Duplicate") || message.includes("duplicate") || message.includes("1062")) {
      res.status(409).json({ error: { code: "conflict", message: "A client with this email already exists." } });
      return;
    }
    throw error;
  }
  res.status(201).json({ data: { id: Number(created.insertId), name: parsed.data.name } });
}));

const JOB_STATUSES = ["lead", "quoted", "approved", "scheduled", "in_progress", "awaiting_client", "completed", "cancelled"] as const;

publicApiRouter.get("/jobs", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const { limit, offset } = parsePagination(req);
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const scope = and(eq(jobs.userId, req.apiKeyUserId!), (JOB_STATUSES as readonly string[]).includes(status) ? eq(jobs.status, status as never) : undefined);
  const [rows, [{ count }]] = await Promise.all([
    db.select({ id: jobs.id, jobNumber: jobs.jobNumber, title: jobs.title, status: jobs.status, clientId: jobs.clientId, priority: jobs.priority, startDate: jobs.startDate, targetDate: jobs.targetDate, budgetAmount: jobs.budgetAmount, createdAt: jobs.createdAt })
      .from(jobs).where(scope).orderBy(desc(jobs.createdAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`COUNT(*)` }).from(jobs).where(scope),
  ]);
  await sendList(res, rows, Number(count), limit, offset);
}));

publicApiRouter.get("/jobs/:id", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "invalid_request", message: "Job id must be a positive integer." } }); return; }
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.userId, req.apiKeyUserId!))).limit(1);
  if (!job) { res.status(404).json({ error: { code: "not_found", message: `No job with id ${id}.` } }); return; }
  res.json({ data: job });
}));

const updateJobSchema = z.object({
  status: z.enum(JOB_STATUSES).optional(),
  title: z.string().trim().min(1).max(255).optional(),
  targetDate: z.string().trim().max(32).optional(),
});

publicApiRouter.patch("/jobs/:id", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "invalid_request", message: "Job id must be a positive integer." } }); return; }
  const parsed = updateJobSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "invalid_request", message: bodyError(parsed) } }); return; }
  if (Object.keys(parsed.data).length === 0) { res.status(400).json({ error: { code: "invalid_request", message: "Provide at least one field to update (status, title, targetDate)." } }); return; }
  if (parsed.data.targetDate && !isValidDateOnly(parsed.data.targetDate)) {
    res.status(400).json({ error: { code: "invalid_request", message: "targetDate: targetDate must be a real date in YYYY-MM-DD format." } });
    return;
  }
  const [job] = await db.select({ id: jobs.id, status: jobs.status, completedAt: jobs.completedAt }).from(jobs).where(and(eq(jobs.id, id), eq(jobs.userId, req.apiKeyUserId!))).limit(1);
  if (!job) { res.status(404).json({ error: { code: "not_found", message: `No job with id ${id}.` } }); return; }
  const updates: Record<string, unknown> = { ...parsed.data, updatedAt: new Date() };
  if (parsed.data.status === "completed" && !job.completedAt) updates.completedAt = new Date();
  if (parsed.data.status !== undefined && parsed.data.status !== "completed") updates.completedAt = null;
  await db.update(jobs).set(updates).where(and(eq(jobs.id, id), eq(jobs.userId, req.apiKeyUserId!)));
  res.json({ data: { id, ...parsed.data } });
}));

publicApiRouter.get("/invoices", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const { limit, offset } = parsePagination(req);
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const scope = and(eq(invoices.userId, req.apiKeyUserId!), ["draft", "sent", "paid", "overdue"].includes(status) ? eq(invoices.status, status as never) : undefined);
  const [rows, [{ count }]] = await Promise.all([
    db.select({ id: invoices.id, invoiceNumber: invoices.invoiceNumber, clientName: invoices.clientName, amount: invoices.amount, status: invoices.status, dueDate: invoices.dueDate, createdAt: invoices.createdAt })
      .from(invoices).where(scope).orderBy(desc(invoices.createdAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`COUNT(*)` }).from(invoices).where(scope),
  ]);
  await sendList(res, rows, Number(count), limit, offset);
}));

const createInvoiceSchema = z.object({
  clientName: z.string().trim().min(1).max(255),
  clientEmail: z.string().trim().email("Invalid email address").max(320).optional(),
  service: z.string().trim().max(2000).optional(),
  amount: z.number().positive("Amount must be greater than zero").max(10_000_000),
  dueDate: z.union([z.literal(""), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must use YYYY-MM-DD")]).optional(),
});

publicApiRouter.post("/invoices", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const parsed = createInvoiceSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "invalid_request", message: bodyError(parsed) } }); return; }
  if (parsed.data.dueDate && !isValidDateOnly(parsed.data.dueDate)) {
    res.status(400).json({ error: { code: "invalid_request", message: "dueDate: dueDate must be a real date in YYYY-MM-DD format." } });
    return;
  }
  const now = new Date();
  const invoiceNumber = `INV-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}-${randomBytes(5).toString("hex").toUpperCase()}`;
  const [result] = await db.insert(invoices).values({
    userId: req.apiKeyUserId!, invoiceNumber, clientName: parsed.data.clientName,
    clientEmail: parsed.data.clientEmail || null, service: parsed.data.service || null,
    amount: (invoiceAmountToCents(parsed.data.amount) / 100).toFixed(2), dueDate: parsed.data.dueDate || null,
  });
  res.status(201).json({ data: { id: Number(result.insertId), invoiceNumber } });
}));

publicApiRouter.get("/invoices/:id", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "invalid_request", message: "Invoice id must be a positive integer." } }); return; }
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.userId, req.apiKeyUserId!))).limit(1);
  if (!inv) { res.status(404).json({ error: { code: "not_found", message: `No invoice with id ${id}.` } }); return; }
  const payments = await db.select().from(invoicePayments)
    .where(and(eq(invoicePayments.invoiceId, id), eq(invoicePayments.userId, req.apiKeyUserId!)))
    .orderBy(desc(invoicePayments.receivedAt));
  const summary = summarizeInvoiceWithStatus(invoiceAmountToCents(inv.amount), inv.status, payments);
  res.json({ data: { ...inv, paidCents: summary.paidCents, balanceCents: summary.balanceCents, paymentState: summary.state, payments } });
}));

const recordPaymentSchema = z.object({
  /** Dollars and cents, for example 125.50. */
  amount: z.number().positive().max(9_999_999).optional(),
  /** Exact cents, an alternative to `amount`. */
  amountCents: z.number().int().positive().max(999_999_999).optional(),
  method: z.enum(["cash", "check", "bank_transfer", "card", "stripe", "other"]).default("other"),
  note: z.string().trim().max(500).optional(),
  receivedAt: z.string().datetime().optional(),
});

/** Turn the API amount input into whole cents. `amount` is dollars and cents; `amountCents` is exact. */
export function parsePaymentAmountInput(input: { amount?: number; amountCents?: number }): { ok: true; amountCents: number } | { ok: false; message: string } {
  if (input.amount !== undefined && input.amountCents !== undefined) return { ok: false, message: "Provide amount or amountCents, not both." };
  if (input.amountCents !== undefined) {
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) return { ok: false, message: "amountCents must be a positive whole number of cents." };
    return { ok: true, amountCents: input.amountCents };
  }
  if (input.amount === undefined) return { ok: false, message: "Provide amount in dollars (for example 125.50), or amountCents." };
  if (!Number.isFinite(input.amount) || input.amount <= 0) return { ok: false, message: "amount must be greater than zero." };
  const cents = Math.round(input.amount * 100);
  if (Math.abs(input.amount * 100 - cents) > 1e-6) return { ok: false, message: "amount can have at most two decimal places (dollars and cents)." };
  return { ok: true, amountCents: cents };
}

/** Record a payment (partial or full) on an invoice. The final payment settles the invoice. */
publicApiRouter.post("/invoices/:id/payments", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "invalid_request", message: "Invoice id must be a positive integer." } }); return; }
  const parsed = recordPaymentSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: { code: "invalid_request", message: bodyError(parsed) } }); return; }
  const amountInput = parsePaymentAmountInput(parsed.data);
  if (!amountInput.ok) { res.status(400).json({ error: { code: "invalid_request", message: amountInput.message } }); return; }
  const amountCents = amountInput.amountCents;
  const userId = req.apiKeyUserId!;
  const receivedAt = parsed.data.receivedAt ? new Date(parsed.data.receivedAt) : new Date();
  try {
    validateReceivedAt(receivedAt);
  } catch (error) {
    res.status(400).json({ error: { code: "invalid_request", message: error instanceof RangeError ? error.message : "Invalid payment date." } });
    return;
  }
  let after;
  let inv: any;
  try {
    const txResult = await db.transaction(async (tx) => {
      const [lockedInv] = await tx.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.userId, userId))).limit(1).for("update");
      if (!lockedInv) { throw new Error("NOT_FOUND"); }
      if (lockedInv.status === "draft") { throw new Error("DRAFT"); }
      const existing = await tx.select({ amountCents: invoicePayments.amountCents }).from(invoicePayments)
        .where(and(eq(invoicePayments.invoiceId, lockedInv.id), eq(invoicePayments.userId, userId)));
      const before = summarizeInvoiceWithStatus(invoiceAmountToCents(lockedInv.amount), lockedInv.status, existing);
      validatePaymentAmount(before.balanceCents, amountCents);
      await tx.insert(invoicePayments).values({
        userId,
        invoiceId: lockedInv.id,
        amountCents,
        method: parsed.data.method,
        note: parsed.data.note || null,
        receivedAt,
      });
      const summaryAfter = summarizeInvoiceWithStatus(invoiceAmountToCents(lockedInv.amount), lockedInv.status, [...existing, { amountCents }]);
      if (summaryAfter.balanceCents === 0) {
        await tx.update(invoices).set({ status: "paid", paidAt: lockedInv.paidAt ?? receivedAt, updatedAt: new Date() })
          .where(and(eq(invoices.id, lockedInv.id), eq(invoices.userId, userId)));
      }
      return { summaryAfter, lockedInv };
    });
    after = txResult.summaryAfter;
    inv = txResult.lockedInv;
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND") { res.status(404).json({ error: { code: "not_found", message: `No invoice with id ${id}.` } }); return; }
    if (error instanceof Error && error.message === "DRAFT") { res.status(400).json({ error: { code: "invalid_request", message: "Draft invoices cannot receive payments. Send the invoice first." } }); return; }
    if (error instanceof RangeError) { res.status(400).json({ error: { code: "invalid_request", message: error.message } }); return; }
    throw error;
  }
  const settled = after.balanceCents === 0;
  if (settled) {
    await deliverWorkflowWebhookEvent(db, userId, "app.invoice.paid", {
      invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: after.amountCents / 100, method: `api:${parsed.data.method}`,
    }).catch(() => undefined);
  }
  res.status(201).json({ data: { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, paidCents: after.paidCents, balanceCents: after.balanceCents, state: after.state, settled } });
}));

publicApiRouter.get("/proposals", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Database temporarily unavailable." } }); return; }
  const { limit, offset } = parsePagination(req);
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const scope = and(eq(proposals.userId, req.apiKeyUserId!), ["draft", "sent", "viewed", "signed", "declined"].includes(status) ? eq(proposals.status, status as never) : undefined);
  const [rows, [{ count }]] = await Promise.all([
    db.select({ id: proposals.id, title: proposals.title, clientName: proposals.clientName, total: proposals.total, status: proposals.status, sentAt: proposals.sentAt, createdAt: proposals.createdAt })
      .from(proposals).where(scope).orderBy(desc(proposals.createdAt)).limit(limit).offset(offset),
    db.select({ count: sql<number>`COUNT(*)` }).from(proposals).where(scope),
  ]);
  await sendList(res, rows, Number(count), limit, offset);
}));

// 404 for unknown /api/v1 paths — consistent error envelope, never the SPA fallback.
publicApiRouter.use((_req, res) => {
  res.status(404).json({ error: { code: "not_found", message: "Unknown API route. See Settings > API Keys for the endpoint reference." } });
});

/* ── Public live-tracking endpoint (no auth, token-gated) ─────────────────────
 * Serves the customer-facing /track/:token page. The token is a 64-hex random
 * value minted ONLY when the owner explicitly starts tracking for a single
 * visit. It expires after 12 hours and is revoked the moment the visit leaves
 * "en_route". The response deliberately contains position and visit context
 * only. Anything identifying a person is deliberately out of scope.
 */
export const trackApiRouter = Router();

const TRACK_TOKEN_RE = /^[0-9a-f]{64}$/;

trackApiRouter.get("/:token", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Tracking temporarily unavailable." } }); return; }
  const token = String(req.params.token ?? "");
  if (!TRACK_TOKEN_RE.test(token)) {
    res.status(404).json({ error: { code: "not_found", message: "This tracking link is not valid." } }); return;
  }
  const [link] = await db.select().from(serviceVisitTrackLinks).where(eq(serviceVisitTrackLinks.token, token)).limit(1);
  if (!link || !link.active || link.revokedAt || link.expiresAt.getTime() <= Date.now()) {
    res.status(404).json({ error: { code: "not_found", message: "This tracking link is no longer active." } }); return;
  }
  const [visit] = await db.select().from(serviceVisits).where(and(eq(serviceVisits.id, link.visitId), eq(serviceVisits.userId, link.userId))).limit(1);
  if (!visit) {
    res.status(404).json({ error: { code: "not_found", message: "This tracking link is no longer active." } }); return;
  }
  // Once the visit leaves "en_route", the link self-revokes and the page shows arrival.
  if (visit.status !== "en_route") {
    await db.update(serviceVisitTrackLinks).set({ active: false, revokedAt: new Date() })
      .where(and(eq(serviceVisitTrackLinks.id, link.id), eq(serviceVisitTrackLinks.active, true)));
    res.json({ data: { status: visit.status, position: null } });
    return;
  }
  if (!link.lastViewedAt || Date.now() - link.lastViewedAt.getTime() > 60_000) {
    await db.update(serviceVisitTrackLinks).set({ lastViewedAt: new Date() }).where(eq(serviceVisitTrackLinks.id, link.id));
  }
  const [owner] = await db.select({ businessName: users.businessName }).from(users).where(eq(users.id, link.userId)).limit(1);
  res.json({
    data: {
      status: visit.status,
      jobTitle: visit.title,
      visitWindow: { start: visit.scheduledStart, end: visit.scheduledEnd },
      businessName: owner?.businessName || null,
      position: link.lastLat != null && link.lastLng != null
        ? { lat: link.lastLat, lng: link.lastLng, accuracyMeters: link.lastAccuracy, at: link.lastPingAt }
        : null,
    },
  });
}));

// ── Zero-install subcontractor workflow (public, token-gated) ──────────────────
// Subcontractors never install the app or create an account. Everything they can
// do happens through this token-scoped API: view the job the owner invited them
// to (scope, schedule, and site details the owner wrote; client contact only if
// the owner explicitly allowed it) and respond (accept, decline, complete, or
// send a note back). No client email, budget, internal notes, or other subs are
// ever exposed here, and no endpoint identifies which tokens exist.
export const subApiRouter = Router();

const SUB_TOKEN_RE = /^[0-9a-f]{64}$/;
const SUB_RATE_LIMIT_MAX = 30;
const SUB_RATE_LIMIT_WINDOW_MS = 60_000;
const subHits = new Map<string, number[]>();
const subRateLimited = (key: string) => {
  const now = Date.now();
  const hits = (subHits.get(key) ?? []).filter(t => now - t < SUB_RATE_LIMIT_WINDOW_MS);
  hits.push(now);
  subHits.set(key, hits.slice(-SUB_RATE_LIMIT_MAX * 4));
  return hits.length > SUB_RATE_LIMIT_MAX;
};

// Returns null only for reasons the client can be told honestly: malformed
// token, unknown token, revoked, or expired. A down database is the caller's
// problem (503) and is checked before this runs.
const loadSubAssignment = async (db: NonNullable<Awaited<ReturnType<typeof getDb>>>, rawToken: string) => {
  if (!SUB_TOKEN_RE.test(rawToken)) return null;
  const [assignment] = await db.select().from(jobSubcontractors)
    .where(eq(jobSubcontractors.token, rawToken)).limit(1);
  if (!assignment || !assignment.active || assignment.revokedAt || assignment.expiresAt.getTime() <= Date.now()) return null;
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, assignment.jobId), eq(jobs.userId, assignment.userId))).limit(1);
  if (!job) return null;
  return { assignment, job };
};

subApiRouter.get("/:token", asyncRoute(async (req: Request, res: Response) => {
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Job link temporarily unavailable." } }); return; }
  const loaded = await loadSubAssignment(db, String(req.params.token ?? ""));
  if (!loaded) { res.status(404).json({ error: { code: "not_found", message: "This job link is no longer active." } }); return; }
  const { assignment, job } = loaded;
  const [owner] = await db.select({ businessName: users.businessName }).from(users).where(eq(users.id, assignment.userId)).limit(1);
  let clientContact: { name: string; phone: string | null } | null = null;
  if (assignment.shareClientContact) {
    const [client] = await db.select({ name: clients.name, phone: clients.phone }).from(clients).where(and(eq(clients.id, job.clientId), eq(clients.userId, assignment.userId))).limit(1);
    if (client) clientContact = { name: client.name, phone: client.phone };
  }
  if (!assignment.lastViewedAt || Date.now() - assignment.lastViewedAt.getTime() > 60_000) {
    await db.update(jobSubcontractors).set({ lastViewedAt: new Date() }).where(eq(jobSubcontractors.id, assignment.id));
  }
  res.json({
    data: {
      status: assignment.status,
      businessName: owner?.businessName || null,
      jobNumber: job.jobNumber,
      jobTitle: job.title,
      jobStatus: job.status,
      schedule: { startDate: job.startDate, targetDate: job.targetDate },
      scopeNote: assignment.scopeNote,
      clientContact,
      expiresAt: assignment.expiresAt,
    },
  });
}));

subApiRouter.post("/:token", asyncRoute(async (req: Request, res: Response) => {
  const ip = req.ip ?? "unknown";
  if (subRateLimited(`post:${ip}`)) {
    res.status(429).json({ error: { code: "rate_limited", message: "Too many requests. Try again in a minute." } });
    return;
  }
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Job link temporarily unavailable." } }); return; }
  const loaded = await loadSubAssignment(db, String(req.params.token ?? ""));
  if (!loaded) { res.status(404).json({ error: { code: "not_found", message: "This job link is no longer active." } }); return; }
  const { assignment } = loaded;
  const action = String(req.body?.action ?? "");
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 1000) : "";
  const now = new Date();

  // Every state change is a conditional update on the old status inside a
  // transaction with its note and timeline row. Two concurrent responses can
  // never both win, and a failed insert rolls the status change back.
  if (action === "accept" && assignment.status === "invited") {
    const applied = await db.transaction(async (tx) => {
      const [updated] = await tx.update(jobSubcontractors).set({ status: "accepted", respondedAt: now })
        .where(and(eq(jobSubcontractors.id, assignment.id), eq(jobSubcontractors.userId, assignment.userId), eq(jobSubcontractors.status, "invited")));
      if (!updated.affectedRows) return false;
      await tx.insert(jobSubcontractorNotes).values({ userId: assignment.userId, assignmentId: assignment.id, note: "Invitation accepted." });
      await tx.insert(jobActivities).values({
        userId: assignment.userId, jobId: assignment.jobId, actor: "subcontractor", eventType: "subcontractor_accepted",
        message: "Subcontractor accepted the job invitation.", metadata: JSON.stringify({ assignmentId: assignment.id }),
      });
      return true;
    });
    if (!applied) { res.status(409).json({ error: { code: "conflict", message: "This invite was already answered. Refresh the page." } }); return; }
    res.json({ data: { status: "accepted" } });
    return;
  }
  if (action === "decline" && assignment.status === "invited") {
    const applied = await db.transaction(async (tx) => {
      const [updated] = await tx.update(jobSubcontractors).set({ status: "declined", respondedAt: now })
        .where(and(eq(jobSubcontractors.id, assignment.id), eq(jobSubcontractors.userId, assignment.userId), eq(jobSubcontractors.status, "invited")));
      if (!updated.affectedRows) return false;
      await tx.insert(jobSubcontractorNotes).values({ userId: assignment.userId, assignmentId: assignment.id, note: note || "Invitation declined." });
      await tx.insert(jobActivities).values({
        userId: assignment.userId, jobId: assignment.jobId, actor: "subcontractor", eventType: "subcontractor_declined",
        message: "Subcontractor declined the job invitation.", metadata: JSON.stringify({ assignmentId: assignment.id }),
      });
      return true;
    });
    if (!applied) { res.status(409).json({ error: { code: "conflict", message: "This invite was already answered. Refresh the page." } }); return; }
    res.json({ data: { status: "declined" } });
    return;
  }
  if (action === "complete" && assignment.status === "accepted") {
    const applied = await db.transaction(async (tx) => {
      const [updated] = await tx.update(jobSubcontractors).set({ status: "completed", respondedAt: now })
        .where(and(eq(jobSubcontractors.id, assignment.id), eq(jobSubcontractors.userId, assignment.userId), eq(jobSubcontractors.status, "accepted")));
      if (!updated.affectedRows) return false;
      await tx.insert(jobSubcontractorNotes).values({ userId: assignment.userId, assignmentId: assignment.id, note: note || "Work reported complete." });
      await tx.insert(jobActivities).values({
        userId: assignment.userId, jobId: assignment.jobId, actor: "subcontractor", eventType: "subcontractor_completed",
        message: "Subcontractor reported the work complete.", metadata: JSON.stringify({ assignmentId: assignment.id }),
      });
      return true;
    });
    if (!applied) { res.status(409).json({ error: { code: "conflict", message: "This job changed. Refresh the page before sending another update." } }); return; }
    res.json({ data: { status: "completed" } });
    return;
  }
  if (action === "note" && (assignment.status === "accepted" || assignment.status === "invited")) {
    if (!note) { res.status(400).json({ error: { code: "bad_request", message: "Write a note first." } }); return; }
    await db.insert(jobSubcontractorNotes).values({ userId: assignment.userId, assignmentId: assignment.id, note });
    res.json({ data: { status: assignment.status } });
    return;
  }
  res.status(400).json({ error: { code: "bad_request", message: "That action isn't available for this job link right now." } });
}));

// ── QR asset check-in (public, token-gated) ──────────────────────────────────
// ServiceM8's signature feature, done our way: a scannable label on customer
// equipment. Scanning opens a public page with the asset's identity and
// service history summary, and lets the customer request service for that
// exact asset. Security mirrors the subcontractor link: 64-hex token, no
// account, no enumeration (unknown/inactive/revoked all 404), rate-limited.
// Projection is deliberately narrow: business name, asset name/tag/location,
// last service date and count. NEVER the asset notes, client name, client
// contact details, or anything that identifies other customers.
export const assetApiRouter = Router();

const ASSET_TOKEN_RE = /^[0-9a-f]{64}$/;
const ASSET_RATE_LIMIT_MAX = 30;
const ASSET_RATE_LIMIT_WINDOW_MS = 60_000;
const assetHits = new Map<string, number[]>();
const assetRateLimited = (key: string) => {
  const now = Date.now();
  const hits = (assetHits.get(key) ?? []).filter(t => now - t < ASSET_RATE_LIMIT_WINDOW_MS);
  hits.push(now);
  assetHits.set(key, hits.slice(-ASSET_RATE_LIMIT_MAX * 4));
  return hits.length > ASSET_RATE_LIMIT_MAX;
};

const loadAssetByToken = async (db: NonNullable<Awaited<ReturnType<typeof getDb>>>, rawToken: string) => {
  if (!ASSET_TOKEN_RE.test(rawToken)) return null;
  const [asset] = await db.select().from(customerAssets)
    .where(eq(customerAssets.scanToken, rawToken)).limit(1);
  // Inactive assets answer 404 too: a deactivated label must stop working.
  if (!asset || !asset.active) return null;
  return asset;
};

assetApiRouter.get("/:token", asyncRoute(async (req: Request, res: Response) => {
  const ip = req.ip ?? "unknown";
  if (assetRateLimited(`get:${ip}`)) {
    res.status(429).json({ error: { code: "rate_limited", message: "Too many requests. Try again in a minute." } });
    return;
  }
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Asset link temporarily unavailable." } }); return; }
  const asset = await loadAssetByToken(db, String(req.params.token ?? ""));
  if (!asset) { res.status(404).json({ error: { code: "not_found", message: "This asset label is no longer active." } }); return; }
  const [owner] = await db.select({ businessName: users.businessName, phone: users.phone }).from(users).where(eq(users.id, asset.userId)).limit(1);
  const history = await db.select({ status: jobs.status, completedAt: jobs.completedAt, updatedAt: jobs.updatedAt })
    .from(jobs)
    .where(and(eq(jobs.userId, asset.userId), eq(jobs.clientId, asset.clientId), eq(jobs.customerAssetId, asset.id)))
    .orderBy(desc(jobs.updatedAt))
    .limit(50);
  const services = history.filter(h => h.status === "completed").length;
  const lastServiceAt = history.find(h => h.status === "completed")?.completedAt ?? null;
  // Throttled scan-stamp (like sub lastViewedAt): cheap analytics, no PII.
  if (!asset.lastScanAt || Date.now() - asset.lastScanAt.getTime() > 60_000) {
    await db.update(customerAssets).set({ lastScanAt: new Date() }).where(eq(customerAssets.id, asset.id));
  }
  res.json({
    data: {
      businessName: owner?.businessName || null,
      businessPhone: owner?.phone || null,
      assetName: asset.name,
      assetTag: asset.assetTag || null,
      functionalLocation: asset.functionalLocation || null,
      servicesCompleted: services,
      lastServiceAt,
    },
  });
}));

const ASSET_REQ_PHONE_RE = /^\+?[0-9 \-()]{7,20}$/;
assetApiRouter.post("/:token", asyncRoute(async (req: Request, res: Response) => {
  const ip = req.ip ?? "unknown";
  if (assetRateLimited(`post:${ip}`)) {
    res.status(429).json({ error: { code: "rate_limited", message: "Too many requests. Try again in a minute." } });
    return;
  }
  const db = await getDb();
  if (!db) { res.status(503).json({ error: { code: "service_unavailable", message: "Asset link temporarily unavailable." } }); return; }
  const asset = await loadAssetByToken(db, String(req.params.token ?? ""));
  if (!asset) { res.status(404).json({ error: { code: "not_found", message: "This asset label is no longer active." } }); return; }
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 255) : "";
  const phone = typeof req.body?.phone === "string" ? req.body.phone.trim().slice(0, 32) : "";
  const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 2000) : "";
  if (name.length < 2) { res.status(400).json({ error: { code: "bad_request", message: "Please enter your name." } }); return; }
  if (!ASSET_REQ_PHONE_RE.test(phone)) { res.status(400).json({ error: { code: "bad_request", message: "Please enter a valid phone number." } }); return; }
  if (message.length < 2) { res.status(400).json({ error: { code: "bad_request", message: "Tell us what you need serviced." } }); return; }
  const [created] = await db.insert(assetServiceRequests).values({
    userId: asset.userId, assetId: asset.id, name, phone, message,
  });
  await db.insert(auditLogs).values({
    userId: asset.userId, action: "asset.qr.request", entityType: "assetServiceRequest", entityId: Number(created?.insertId ?? 0),
    details: JSON.stringify({ assetId: asset.id, assetName: asset.name }),
  });
  // Fire-and-forget owner notification (never blocks the customer).
  void sendPushToUser(asset.userId, "Service request from a QR label", `${name} asked about ${asset.name}.`, "/jobs").catch(() => {});
  res.status(201).json({ data: { status: "received" } });
}));
