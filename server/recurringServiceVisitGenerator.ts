/**
 * Shared generator for recurring service visits.
 *
 * Both the on-demand `recurringServicePlans.generateNextVisit` mutation and the
 * hourly background sweep use this so a plan's nextVisitAt advances exactly once
 * per generated visit, even under concurrent callers.
 */
import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { jobs, recurringServicePlans, serviceVisits, customerAssets } from "../drizzle/schema";
import { nextRecurringServiceDate } from "../shared/recurringServicePlans";

export type GenerateResult = { id: number; created: boolean };

export async function generateNextServiceVisit(
  db: any,
  planId: number,
  userId: number,
): Promise<GenerateResult> {
  const txResult = await db.transaction(async (tx: any) => {
    const [plan] = await tx.select().from(recurringServicePlans)
      .where(and(eq(recurringServicePlans.id, planId), eq(recurringServicePlans.userId, userId), eq(recurringServicePlans.active, true)))
      .limit(1).for("update");
    if (!plan?.nextVisitAt) throw new TRPCError({ code: "NOT_FOUND", message: "Active recurring plan not found." });
    const [job] = await tx.select({ id: jobs.id, clientId: jobs.clientId, status: jobs.status }).from(jobs)
      .where(and(eq(jobs.id, plan.jobId), eq(jobs.userId, userId))).limit(1);
    if (!job) throw new TRPCError({ code: "NOT_FOUND", message: "Job not found." });
    if (["completed", "cancelled"].includes(job.status)) throw new TRPCError({ code: "CONFLICT", message: "This job is completed or cancelled. Resume active work before generating a future visit." });
    if (plan.customerAssetId) {
      const [asset] = await tx.select({ id: customerAssets.id }).from(customerAssets).where(and(
        eq(customerAssets.id, plan.customerAssetId),
        eq(customerAssets.userId, userId),
        eq(customerAssets.clientId, job.clientId),
        eq(customerAssets.active, true),
      )).limit(1);
      if (!asset) throw new TRPCError({ code: "CONFLICT", message: "Linked asset is inactive or no longer belongs to this job's client. Reactivate the asset before generating a visit." });
    }
    const start = plan.nextVisitAt;
    const end = new Date(start.getTime() + plan.durationMinutes * 60_000);
    const [existing] = await tx.select({ id: serviceVisits.id }).from(serviceVisits)
      .where(and(eq(serviceVisits.userId, userId), eq(serviceVisits.recurringServicePlanId, plan.id), eq(serviceVisits.scheduledStart, start))).limit(1);
    if (existing) return { id: existing.id, created: false as const };
    let insertedId: number | null = null;
    try {
      const [inserted] = await tx.insert(serviceVisits).values({ userId, jobId: plan.jobId, recurringServicePlanId: plan.id, title: plan.serviceName, scheduledStart: start, scheduledEnd: end, clientVisible: false });
      insertedId = Number(inserted.insertId);
    } catch (error) {
      if (!String(error).includes("serviceVisits_recurring_plan_start_unique_idx")) throw error;
      const [duplicate] = await tx.select({ id: serviceVisits.id }).from(serviceVisits)
        .where(and(eq(serviceVisits.userId, userId), eq(serviceVisits.recurringServicePlanId, plan.id), eq(serviceVisits.scheduledStart, start))).limit(1);
      if (duplicate) return { id: duplicate.id, created: false as const };
      throw error;
    }
    const recurrenceInput = { frequency: plan.frequency, weekday: plan.weekday, dayOfMonth: plan.dayOfMonth, startDate: plan.startDate, endDate: plan.endDate } as const;
    const nextDate = nextRecurringServiceDate(recurrenceInput, start.toISOString().slice(0, 10));
    const nextAfterGenerated = nextDate === start.toISOString().slice(0, 10)
      ? nextRecurringServiceDate(recurrenceInput, new Date(start.getTime() + 86_400_000).toISOString().slice(0, 10))
      : nextDate;
    const nextVisitAt = nextAfterGenerated ? new Date(`${nextAfterGenerated}T${plan.startTime}:00.000Z`) : null;
    await tx.update(recurringServicePlans).set({ nextVisitAt }).where(and(eq(recurringServicePlans.id, plan.id), eq(recurringServicePlans.userId, userId)));
    return { id: insertedId!, created: true as const };
  });
  return txResult;
}
