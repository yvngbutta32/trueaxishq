/**
 * Owner-scoped delivery health summary for the Integration Hub.
 *
 * One read-only view answers three questions for each connector the app
 * actually delivers through: is it configured, when did it last work, and what
 * failed most recently. It never sends, retries, or changes provider state,
 * and it never returns credentials.
 *
 * The builder is pure so the state rules can be tested without a database.
 */

export type DeliveryHealthState = "ready" | "attention" | "not_configured";

export type DeliveryHealthItem = {
  id: "email" | "payments" | "google_calendar" | "sms" | "push" | "webhooks";
  label: string;
  state: DeliveryHealthState;
  detail: string;
  lastSuccessAt: Date | null;
  lastAttemptAt: Date | null;
  lastError: string | null;
};

export type DeliveryHealthInput = {
  email: { configured: boolean; sender: string | null };
  payments: {
    platformConfigured: boolean;
    account: { chargesEnabled: boolean; detailsSubmitted: boolean; connectedAt: Date | null } | null;
  };
  calendar: {
    syncEnabled: boolean;
    lastSyncedAt: Date | null;
    lastError: string | null;
    lastErrorAt: Date | null;
  } | null;
  sms: {
    deliveryReady: boolean;
    customerConnected: boolean;
    lastSendAt: Date | null;
  };
  push: { deviceCount: number };
  webhooks: {
    activeCount: number;
    deliveredCount: number;
    pendingCount: number;
    terminalCount: number;
    lastAttemptAt: Date | null;
    lastSuccessAt: Date | null;
    lastError: string | null;
  };
};

export function buildIntegrationDeliveryHealth(input: DeliveryHealthInput): DeliveryHealthItem[] {
  const { email, payments, calendar, sms, push, webhooks } = input;

  const emailItem: DeliveryHealthItem = email.configured
    ? {
        id: "email",
        label: "Transactional email",
        state: "ready",
        detail: email.sender
          ? `SMTP is configured${email.sender ? ` for ${email.sender}` : ""}.`
          : "SMTP is configured.",
        lastSuccessAt: null,
        lastAttemptAt: null,
        lastError: null,
      }
    : {
        id: "email",
        label: "Transactional email",
        state: "not_configured",
        detail: "Email is not configured. Messages log to the server console instead of sending.",
        lastSuccessAt: null,
        lastAttemptAt: null,
        lastError: null,
      };

  let paymentsItem: DeliveryHealthItem;
  if (!payments.platformConfigured) {
    paymentsItem = {
      id: "payments",
      label: "Card payments (Stripe)",
      state: "not_configured",
      detail: "Stripe is not configured on this deployment. You can still mark invoices paid manually.",
      lastSuccessAt: null,
      lastAttemptAt: null,
      lastError: null,
    };
  } else if (!payments.account) {
    paymentsItem = {
      id: "payments",
      label: "Card payments (Stripe)",
      state: "attention",
      detail: "Stripe is configured, but no Stripe account is connected yet.",
      lastSuccessAt: null,
      lastAttemptAt: null,
      lastError: null,
    };
  } else if (payments.account.chargesEnabled) {
    paymentsItem = {
      id: "payments",
      label: "Card payments (Stripe)",
      state: "ready",
      detail: "Your Stripe account is connected and charges are enabled.",
      lastSuccessAt: payments.account.connectedAt,
      lastAttemptAt: null,
      lastError: null,
    };
  } else {
    paymentsItem = {
      id: "payments",
      label: "Card payments (Stripe)",
      state: "attention",
      detail: payments.account.detailsSubmitted
        ? "Stripe is reviewing your account. Card checkout unlocks after approval."
        : "Stripe onboarding is not finished yet. Complete it to accept card payments.",
      lastSuccessAt: null,
      lastAttemptAt: null,
      lastError: null,
    };
  }

  let calendarItem: DeliveryHealthItem;
  if (!calendar) {
    calendarItem = {
      id: "google_calendar",
      label: "Google Calendar sync",
      state: "not_configured",
      detail: "Google Calendar is not connected. The subscription calendar feed works without it.",
      lastSuccessAt: null,
      lastAttemptAt: null,
      lastError: null,
    };
  } else if (!calendar.syncEnabled) {
    calendarItem = {
      id: "google_calendar",
      label: "Google Calendar sync",
      state: "attention",
      detail: "Calendar sync is paused. Reconnect Google Calendar to resume it.",
      lastSuccessAt: calendar.lastSyncedAt,
      lastAttemptAt: calendar.lastErrorAt,
      lastError: calendar.lastError,
    };
  } else if (calendar.lastError) {
    calendarItem = {
      id: "google_calendar",
      label: "Google Calendar sync",
      state: "attention",
      detail: "The last sync reported an error. The next hourly run will retry.",
      lastSuccessAt: calendar.lastSyncedAt,
      lastAttemptAt: calendar.lastErrorAt,
      lastError: calendar.lastError,
    };
  } else {
    calendarItem = {
      id: "google_calendar",
      label: "Google Calendar sync",
      state: "ready",
      detail: "Calendar sync is on. Changes to bookings are pushed to Google Calendar each hour.",
      lastSuccessAt: calendar.lastSyncedAt,
      lastAttemptAt: calendar.lastErrorAt,
      lastError: null,
    };
  }

  const smsItem: DeliveryHealthItem = sms.deliveryReady
    ? {
        id: "sms",
        label: "SMS (Twilio)",
        state: "ready",
        detail: sms.customerConnected
          ? "SMS sends through your own Twilio account."
          : "SMS sends through the Twilio account configured on this server.",
        lastSuccessAt: sms.lastSendAt,
        lastAttemptAt: sms.lastSendAt,
        lastError: null,
      }
    : {
        id: "sms",
        label: "SMS (Twilio)",
        state: "not_configured",
        detail: "SMS is not connected. Messages stay in console mode until you connect Twilio.",
        lastSuccessAt: null,
        lastAttemptAt: sms.lastSendAt,
        lastError: null,
      };

  const pushItem: DeliveryHealthItem = push.deviceCount > 0
    ? {
        id: "push",
        label: "Browser push",
        state: "ready",
        detail: `${push.deviceCount} device${push.deviceCount === 1 ? " receives" : "s receive"} push alerts.`,
        lastSuccessAt: null,
        lastAttemptAt: null,
        lastError: null,
      }
    : {
        id: "push",
        label: "Browser push",
        state: "not_configured",
        detail: "No device is subscribed to push alerts yet.",
        lastSuccessAt: null,
        lastAttemptAt: null,
        lastError: null,
      };

  let webhooksItem: DeliveryHealthItem;
  if (webhooks.activeCount === 0 && webhooks.deliveredCount + webhooks.pendingCount + webhooks.terminalCount === 0) {
    webhooksItem = {
      id: "webhooks",
      label: "Outbound webhooks",
      state: "not_configured",
      detail: "No outbound webhooks are active.",
      lastSuccessAt: null,
      lastAttemptAt: null,
      lastError: null,
    };
  } else if (webhooks.terminalCount > 0) {
    webhooksItem = {
      id: "webhooks",
      label: "Outbound webhooks",
      state: "attention",
      detail: `${webhooks.terminalCount} deliver${webhooks.terminalCount === 1 ? "y" : "ies"} stopped after repeated failures. Review them in Workflow Webhooks.`,
      lastSuccessAt: webhooks.lastSuccessAt,
      lastAttemptAt: webhooks.lastAttemptAt,
      lastError: webhooks.lastError,
    };
  } else if (webhooks.pendingCount > 0) {
    webhooksItem = {
      id: "webhooks",
      label: "Outbound webhooks",
      state: "attention",
      detail: `${webhooks.pendingCount} deliver${webhooks.pendingCount === 1 ? "y is" : "ies are"} waiting for a retry.`,
      lastSuccessAt: webhooks.lastSuccessAt,
      lastAttemptAt: webhooks.lastAttemptAt,
      lastError: webhooks.lastError,
    };
  } else {
    webhooksItem = {
      id: "webhooks",
      label: "Outbound webhooks",
      state: "ready",
      detail: `${webhooks.deliveredCount} deliver${webhooks.deliveredCount === 1 ? "y" : "ies"} accepted. No failures are waiting.`,
      lastSuccessAt: webhooks.lastSuccessAt,
      lastAttemptAt: webhooks.lastAttemptAt,
      lastError: null,
    };
  }

  return [emailItem, paymentsItem, calendarItem, smsItem, pushItem, webhooksItem];
}
