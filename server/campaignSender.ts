import { and, eq, lte, sql, inArray, lt } from "drizzle-orm";
import { getDb } from "./db";
import { campaigns, campaignRecipients, users, clients, invoices, jobs } from "../drizzle/schema";
import { sendEmail } from "./_core/email";
import { sendMeteredSms } from "./_core/smsMeter";
import { logger } from "./logger";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

export type CampaignAudience = "all_clients" | "unpaid_invoices" | "completed_jobs" | "inactive_90d";

type CampaignRecipientRow = { clientId: number | null; name: string; recipient: string };

function clientSelect(db: Db) {
  return db.select({ id: clients.id, name: clients.name, email: clients.email, phone: clients.phone, updatedAt: clients.updatedAt }).from(clients);
}

export async function resolveCampaignAudience(db: Db, userId: number, audience: CampaignAudience): Promise<CampaignRecipientRow[]> {
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  let clientRows: Array<{ id: number; name: string; email: string | null; phone: string | null; updatedAt: Date | null }> = [];
  if (audience === "all_clients") {
    clientRows = await clientSelect(db).where(eq(clients.userId, userId));
  } else if (audience === "inactive_90d") {
    clientRows = await clientSelect(db).where(and(eq(clients.userId, userId), lt(clients.updatedAt, ninetyDaysAgo)));
  } else {
    const rows = audience === "unpaid_invoices"
      ? await db.select({ clientId: invoices.clientId }).from(invoices).where(and(eq(invoices.userId, userId), sql`${invoices.status} IN ('sent','overdue','draft')`))
      : await db.select({ clientId: jobs.clientId }).from(jobs).where(and(eq(jobs.userId, userId), eq(jobs.status, "completed")));
    const ids = Array.from(new Set(rows.map((r: { clientId: number | null }) => r.clientId).filter((v): v is number => Boolean(v))));
    if (ids.length) clientRows = await clientSelect(db).where(and(eq(clients.userId, userId), inArray(clients.id, ids)));
  }
  const out: CampaignRecipientRow[] = [];
  const seen = new Set<string>();
  for (const c of clientRows) {
    const recipient = c.email || c.phone;
    if (!recipient) continue;
    if (seen.has(recipient)) continue;
    seen.add(recipient);
    out.push({ clientId: c.id, name: c.name, recipient });
  }
  return out;
}

export function renderCampaignBody(body: string, name: string, business: string): string {
  return body.replace(/\{name\}/g, name || "there").replace(/\{business\}/g, business);
}

export async function executeCampaignSend(db: Db, campaignId: number, userId: number): Promise<{ sent: number; delivered: number; failed: number }> {
  const [campaign] = await db.select().from(campaigns).where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, userId))).limit(1);
  if (!campaign) throw new Error("Campaign not found.");
  if (campaign.status === "sending" || campaign.status === "sent") throw new Error("Campaign already sent or in progress.");
  const recipients = await resolveCampaignAudience(db, userId, campaign.audience as CampaignAudience);
  if (recipients.length === 0) throw new Error("No recipients match this audience.");
  // Atomically claim the send: only the first caller transitions status to
  // "sending". Concurrent callers (e.g. a scheduled sweep racing a manual
  // send) see 0 affected rows and abort instead of double-sending.
  const claim = await db.update(campaigns).set({ status: "sending", recipientCount: recipients.length }).where(and(eq(campaigns.id, campaign.id), eq(campaigns.userId, userId), eq(campaigns.status, campaign.status)));
  if (!claim[0]?.affectedRows) throw new Error("Campaign already sent or in progress.");
  const [user] = await db.select({ name: users.name, businessName: users.businessName }).from(users).where(eq(users.id, userId)).limit(1);
  const business = user?.businessName || user?.name || "Your service provider";
  let delivered = 0;
  let failed = 0;
  const rows: Array<{ campaignId: number; userId: number; clientId: number | null; recipient: string; status: "sent" | "failed"; error?: string; sentAt?: Date }> = [];
  for (const r of recipients) {
    try {
      if (campaign.channel === "email") {
        if (!r.recipient.includes("@")) throw new Error("No email address");
        await sendEmail({ to: r.recipient, subject: campaign.subject || campaign.name, html: renderCampaignBody(campaign.body, r.name, business) });
      } else {
        await sendMeteredSms(db, userId, { to: r.recipient, body: renderCampaignBody(campaign.body, r.name, business) });
      }
      rows.push({ campaignId: campaign.id, userId, clientId: r.clientId, recipient: r.recipient, status: "sent", sentAt: new Date() });
      delivered++;
    } catch (err) {
      failed++;
      rows.push({ campaignId: campaign.id, userId, clientId: r.clientId, recipient: r.recipient, status: "failed", error: (err instanceof Error ? err.message : "send failed").slice(0, 500) });
    }
  }
  if (rows.length) await db.insert(campaignRecipients).values(rows);
  await db.update(campaigns).set({ status: failed === recipients.length ? "failed" : "sent", sentAt: new Date(), deliveredCount: delivered, failedCount: failed }).where(and(eq(campaigns.id, campaign.id), eq(campaigns.userId, userId)));
  return { sent: recipients.length, delivered, failed };
}

export async function runScheduledCampaigns(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const now = new Date();
  const due = await db.select({ id: campaigns.id, userId: campaigns.userId }).from(campaigns).where(and(eq(campaigns.status, "scheduled"), lte(campaigns.scheduledAt, now)));
  for (const c of due) {
    try {
      await executeCampaignSend(db, c.id, c.userId);
      logger.info(`[Jobs] Scheduled campaign ${c.id} sent.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("already sent or in progress")) continue;
      logger.exception(err, `[Jobs] Scheduled campaign ${c.id} failed:`);
      await db.update(campaigns).set({ status: "failed" }).where(eq(campaigns.id, c.id));
    }
  }
}