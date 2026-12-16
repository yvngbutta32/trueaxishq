/**
 * TrueAxis HQ — Plan & Price Definitions (SINGLE SOURCE OF TRUTH)
 *
 * Shared by the billing server (Stripe inline price_data) and the public
 * pricing page, so marketing can never drift from what we charge.
 *
 * Pricing strategy (owner-set, Oct 2026): maximize revenue while staying fair.
 * - Starter $49/mo: priced at the Jobber/HousecallPro entry band, with the
 *   operating features included in the plan; paid communications are separate.
 * - Pro $129/mo: HCP Essentials' price point with their MAX-tier feature set —
 *   2-way texting and AI voice cost $249-348+ elsewhere; we bundle both.
 * - Agency $299/mo: matches HCP MAX with white-label + sub-accounts on top;
 *   Buildertrend charges $399+ for less.
 * - Annual = 20% discount, applied consistently across all plans.
 * Prices are in cents. Stripe uses inline price_data (no dashboard setup).
 */

export type PlanId = "starter" | "pro" | "agency";

export interface Plan {
  id: PlanId;
  name: string;
  description: string;
  monthlyPrice: number; // in cents
  annualPrice: number;  // in cents (per month, billed annually)
  features: string[];
  highlighted: boolean;
}

export const PLANS: Record<PlanId, Plan> = {
  starter: {
    id: "starter",
    name: "Starter",
    description: "Everything a solo operator needs to run like a full crew.",
    monthlyPrice: 4900,   // $49/mo
    annualPrice: 3920,    // $39.20/mo billed annually ($470.40/yr)
    features: [
      "Full client & job CRM",
      "Client intake forms",
      "Smart scheduling",
      "Automated invoicing",
      "Automated email follow-ups",
      "SMS & voice: connect your own provider or prepay usage",
      "Live 'on my way' client tracking",
      "Client portal",
      "Analytics dashboard",
      "1 booking page",
      "QuickBooks-format CSV export",
      "Email support",
    ],
    highlighted: false,
  },
  pro: {
    id: "pro",
    name: "Pro",
    description: "The full operation: dispatch, routing, subs, and Pulse AI.",
    monthlyPrice: 12900,  // $129/mo — HCP Essentials price point with their MAX-tier feature set
    annualPrice: 10320,   // $103.20/mo billed annually ($1,238.40/yr)
    features: [
      "Everything in Starter, plus:",
      "Route planning + capacity forecast",
      "Price book + custom report builder",
      "Zero-install subcontractor jobs",
      "Outbound webhooks + public REST API",
      "AI voice receptionist with customer-funded communications",
      "Client Pulse AI™ relationship insights",
      "Full analytics + insights",
      "Automated invoicing + reminders",
      "Customer-funded SMS usage",
      "Priority support",
    ],
    highlighted: true,
  },
  agency: {
    id: "agency",
    name: "Agency",
    description: "Multi-crew and multi-location operators who need their own brand on everything.",
    monthlyPrice: 29900,  // $299/mo — matches HCP MAX with white-label + sub-accounts on top
    annualPrice: 23920,   // $239.20/mo billed annually ($2,870.40/yr)
    features: [
      "Everything in Pro, plus:",
      "White-label booking pages",
      "Up to 10 managed client workspaces (sub-accounts)",
      "Customer-funded SMS and voice usage",
      "Highest-priority support",
    ],
    highlighted: false,
  },
};

export const PLAN_LIST = Object.values(PLANS);

// ── Provider-funded communications ────────────────────────────────────────
// No platform-managed voice minutes are included in any plan. A customer must
// connect their own provider or prepay TrueAxis-managed usage before delivery.
export const VOICE_LINE_MINUTES: Record<string, number> = {
  free: 0,
  starter: 0,
  pro: 0,
  agency: 0,
};

// ── Agency sub-accounts (managed client workspaces) ───────────────────────
// The Agency tier is the only plan that can create sub-accounts. Each
// sub-account is a full workspace (Pro feature set) for one of the operator's
// crews, locations, or managed client businesses. Communications remain
// customer-funded per workspace and are never absorbed by this tier.
export const SUB_ACCOUNT_LIMITS: Record<string, number> = {
  free: 0,
  starter: 0,
  pro: 0,
  agency: 10,
};

export function subAccountLimitFor(planId: string | null | undefined): number {
  const key = (planId ?? "free").trim().toLowerCase();
  return SUB_ACCOUNT_LIMITS[key] ?? 0;
}

export function voiceLineMinutesFor(planId: string | null | undefined): number {
  const key = (planId ?? "free").trim().toLowerCase();
  return VOICE_LINE_MINUTES[key] ?? 0;
}

// ── SMS allowance ─────────────────────────────────────────────────────────
// Zero by design: TrueAxis never absorbs provider costs for a subscription.
// Customer-owned Twilio or prepaid managed usage is required for delivery.
export const SMS_INCLUDED_MONTHLY: Record<string, number> = {
  free: 0,
  starter: 0,
  pro: 0,
  agency: 0,
};

export function smsIncludedFor(planId: string | null | undefined): number {
  const key = (planId ?? "free").trim().toLowerCase();
  return SMS_INCLUDED_MONTHLY[key] ?? SMS_INCLUDED_MONTHLY.free;
}

// ── Plan-gated features (server-enforced, client-reflected) ────────────
// The Pro and Agency plans unlock the advanced operating layer. Free and
// Starter are honest, complete tools for their tier — never crippled traps.
export const PRO_FEATURES = [
  "liveTracking", "routeOptimizer", "capacityForecast", "priceBook",
  "customReports", "subcontractors", "restApi", "webhooks", "voiceAgent", "subAccounts",
] as const;
export type ProFeature = typeof PRO_FEATURES[number];

export const PRO_FEATURE_LABELS: Record<ProFeature, string> = {
  liveTracking: "Live customer tracking links",
  routeOptimizer: "Route optimization & geocoding",
  capacityForecast: "Capacity forecasting",
  priceBook: "Price book",
  customReports: "Custom report builder",
  subcontractors: "Subcontractor workflow",
  restApi: "Public REST API keys",
  webhooks: "Outbound webhooks",
  voiceAgent: "AI voice receptionist",
  subAccounts: "Managed client workspaces (sub-accounts)",
};

/** The lowest tier that unlocks each gated feature. Starter carries the
 *  flagship claims the pricing card advertises at $49 (live tracking);
 *  the advanced operating layer stays Pro. Oct 2026 truth-in-advertising fix. */
export const FEATURE_MIN_PLAN: Record<ProFeature, "starter" | "pro" | "agency"> = {
  liveTracking: "starter",
  routeOptimizer: "pro",
  capacityForecast: "pro",
  priceBook: "pro",
  customReports: "pro",
  subcontractors: "pro",
  restApi: "pro",
  webhooks: "pro",
  voiceAgent: "pro",
  subAccounts: "agency",
};

const PLAN_RANK: Record<string, number> = { free: 0, starter: 1, pro: 2, agency: 3 };

/** Human name of the cheapest plan that unlocks a gated feature — used by
 *  server errors and client lock cards so upgrade copy is never wrong. */
export function featureMinPlanLabel(feature: ProFeature): string {
  const min = FEATURE_MIN_PLAN[feature];
  return min === "starter" ? "Starter" : min === "agency" ? "Agency" : "Pro";
}

export function planUnlocksProFeature(planId: string | null | undefined, feature: ProFeature): boolean {
  const plan = (planId ?? "free").trim().toLowerCase();
  return (PLAN_RANK[plan] ?? 0) >= PLAN_RANK[FEATURE_MIN_PLAN[feature]];
}

export function featureEntitlements(planId: string | null | undefined): Record<ProFeature, boolean> {
  const entries = PRO_FEATURES.map(feature => [feature, planUnlocksProFeature(planId, feature)] as const);
  return Object.fromEntries(entries) as Record<ProFeature, boolean>;
}
