import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");

function section(startMarker: string, endMarker: string, source = routers) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  return source.slice(start, end);
}

describe("full-app audit round 15: confirmed fixes", () => {
  it("sends the normalized client email to the workflow webhook", () => {
    const clients = section("clients: router({", "  // ── Recurring Invoices");
    // DB insert and webhook payload both normalize empty email to null
    expect(clients).toContain('email: input.email || null');
    const create = section("create: protectedProcedure", "update: protectedProcedure", clients);
    expect(create).toContain('email: input.email || null');
  });

  it("strips internal ids from the public proposal response", () => {
    const getPublic = section("getPublic: publicProcedure", "create: protectedProcedure");
    expect(getPublic).toContain("const { declineReason: _declineReason, userId: _userId, clientId: _clientId, linkedInvoiceId: _linkedInvoiceId, ...publicProposal } = row;");
    expect(getPublic).toContain("return { ...publicProposal, continuation };");
  });

  it("verifies the document file URL matches the stored key", () => {
    const docs = section("documents: router({", "  // ── Recurring Invoices");
    expect(docs).toContain('!input.fileUrl.includes(expectedPrefix)');
  });
});
