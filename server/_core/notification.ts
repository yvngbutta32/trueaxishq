import { TRPCError } from "@trpc/server";
import { sendEmail } from "./email";

export type NotificationPayload = {
  title: string;
  content: string;
};

const TITLE_MAX_LENGTH = 1200;
const CONTENT_MAX_LENGTH = 20000;

const trimValue = (value: string): string => value.trim();
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const validatePayload = (input: NotificationPayload): NotificationPayload => {
  if (!isNonEmptyString(input.title)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Notification title is required." });
  }
  if (!isNonEmptyString(input.content)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Notification content is required." });
  }

  const title = trimValue(input.title);
  const content = trimValue(input.content);
  if (title.length > TITLE_MAX_LENGTH) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `Notification title must be at most ${TITLE_MAX_LENGTH} characters.` });
  }
  if (content.length > CONTENT_MAX_LENGTH) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `Notification content must be at most ${CONTENT_MAX_LENGTH} characters.` });
  }
  return { title, content };
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>\"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '\"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

/**
 * Delivers owner alerts without a platform service. Configure OWNER_EMAIL for
 * SMTP delivery; without SMTP, the existing email adapter logs a safe console
 * fallback and callers still receive a successful local-handling result.
 */
export async function notifyOwner(payload: NotificationPayload): Promise<boolean> {
  const { title, content } = validatePayload(payload);
  const recipient = process.env.OWNER_EMAIL?.trim() || process.env.SUPPORT_EMAIL?.trim();
  if (!recipient) {
    console.info(`[Notification → console] ${title}\n${content}`);
    return true;
  }

  const result = await sendEmail({
    to: recipient,
    subject: `[TrueAxis HQ] ${title}`,
    html: `<h2>${escapeHtml(title)}</h2><p style="white-space:pre-wrap">${escapeHtml(content)}</p>`,
  });
  return result.success;
}
