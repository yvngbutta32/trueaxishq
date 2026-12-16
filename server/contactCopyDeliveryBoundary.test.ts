import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const contactSource = fs.readFileSync(path.resolve(import.meta.dirname, "../client/src/pages/Contact.tsx"), "utf8");

describe("public contact delivery boundary", () => {
  it("keeps the public contact flow form-only and avoids unsupported mailbox promises", () => {
    expect(contactSource).toContain("Message received and saved in TrueAxis HQ.");
    expect(contactSource).toContain("Your message was received and saved in TrueAxis HQ for review.");
    expect(contactSource).toContain("No separate email setup is required.");
    expect(contactSource).not.toContain("We'll be in touch within 4 hours.");
    expect(contactSource).not.toContain("Please email us directly at support@trueaxishq.com");
    expect(contactSource).not.toContain("support@trueaxishq.com");
    expect(contactSource).not.toContain("billing@trueaxishq.com");
    expect(contactSource).not.toContain("sales@trueaxishq.com");
  });
});
