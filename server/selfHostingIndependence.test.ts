import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

describe("self-hosting independence contract", () => {
  it("has no Manus build/runtime package or debug collector", () => {
    const packageJson = source("package.json");
    const vite = source("vite.config.ts");
    expect(packageJson).not.toContain("vite-plugin-manus-runtime");
    expect(vite).not.toMatch(/manus|__manus__/i);
    expect(existsSync(resolve(process.cwd(), "client/public/__manus__"))).toBe(false);
  });

  it("uses local storage and local notification adapters", () => {
    const storage = source("server/storage.ts");
    const notification = source("server/_core/notification.ts");
    expect(storage).not.toContain("AI_API");
    expect(storage).toContain("STORAGE_DIR");
    expect(notification).not.toContain("WebDevService");
    expect(notification).not.toContain("forgeApi");
  });

  it("keeps social metadata local", () => {
    const index = source("client/index.html");
    expect(index).not.toContain("cloudfront.net");
    expect(index).toContain('/og-social-card.png');
  });
});
