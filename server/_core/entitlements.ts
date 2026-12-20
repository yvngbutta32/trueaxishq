import { and, eq } from "drizzle-orm";
import { getDb } from "../db";
import { users } from "../../drizzle/schema";
import { TRPCError } from "@trpc/server";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
import { PRO_FEATURES, PRO_FEATURE_LABELS, featureEntitlements, featureMinPlanLabel, type ProFeature } from "../../shared/plans";

/** Reads the account's plan tier. Missing/unknown plans fall back to "free" —
 *  never to full access. */
export async function getPlanTier(db: Db, userId: number): Promise<string> {
  const [row] = await db.select({ planId: users.planId, parentUserId: users.parentUserId }).from(users).where(eq(users.id, userId)).limit(1);
  // Agency sub-accounts run the Pro feature set only while the parent
  // workspace is still on the Agency plan. A cancelled parent drops them to free.
  if (row?.parentUserId) {
    const [parent] = await db.select({ planId: users.planId }).from(users).where(eq(users.id, row.parentUserId)).limit(1);
    const parentPlan = (parent?.planId ?? "free").trim().toLowerCase() || "free";
    return parentPlan === "agency" ? "pro" : "free";
  }
  return (row?.planId ?? "free").trim().toLowerCase() || "free";
}

export async function getEntitlements(db: Db, userId: number) {
  const planId = await getPlanTier(db, userId);
  return { planId, features: featureEntitlements(planId) };
}

/** Server-side hard gate for Pro-plan features. Every gated router procedure
 *  calls this first, so client locks are UX only — enforcement is here. */
export async function requirePlanFeature(db: Db, userId: number, feature: ProFeature): Promise<void> {
  if (!(PRO_FEATURES as readonly string[]).includes(feature)) throw new Error(`Unknown feature gate: ${feature}`);
  const planId = await getPlanTier(db, userId);
  const features = featureEntitlements(planId);
  if (!features[feature]) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `${PRO_FEATURE_LABELS[feature]} is part of the ${featureMinPlanLabel(feature)} plan. Upgrade in Settings → Billing to unlock it.`,
    });
  }
}
