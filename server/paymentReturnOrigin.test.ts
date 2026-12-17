import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTrustedPaymentReturnOrigin } from "./paymentReturnOrigin";

const deploymentOrigin = "https://deploy.example.test";

describe("payment return origin validation", () => {
  beforeEach(() => {
    vi.stubEnv("SITE_ORIGIN", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows the deployment origin only when explicitly configured", () => {
    expect(getTrustedPaymentReturnOrigin(deploymentOrigin)).toBeNull();

    vi.stubEnv("SITE_ORIGIN", deploymentOrigin);
    expect(getTrustedPaymentReturnOrigin(deploymentOrigin)).toBe(deploymentOrigin);

    vi.stubEnv("SITE_ORIGIN", "https://other-deployment.example");
    expect(getTrustedPaymentReturnOrigin(deploymentOrigin)).toBeNull();
  });

  it.each([
    "https://trueaxishq.com",
    "https://www.trueaxishq.com",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ])("preserves existing trusted origin %s with or without configuration", (origin) => {
    expect(getTrustedPaymentReturnOrigin(origin)).toBe(origin);
    vi.stubEnv("SITE_ORIGIN", deploymentOrigin);
    expect(getTrustedPaymentReturnOrigin(origin)).toBe(origin);
  });

  it("does not trust the retired SkillBridge hostname after the TrueAxis rename", () => {
    expect(getTrustedPaymentReturnOrigin("https://skillbridge-gipzwtye.manus.space")).toBeNull();
  });

  it.each(["https://trueaxishq.manus.space", "https://3000-example.manus.computer"])(
    "rejects retired Manus host %s",
    (origin) => expect(getTrustedPaymentReturnOrigin(origin)).toBeNull(),
  );

  it.each([
    "https://other.example.test",
    "https://example.test",
    "https://attacker.example.test",
    "https://subdomain.deploy.example.test",
    "https://deploy.example.test.attacker.example",
    "https://deploy.example.test:8443",
    "http://deploy.example.test",
    "https://attacker.example",
    "https://trueaxishq.com.attacker.example",
    "https://manus.computer.attacker.example",
    "https://manus.computer",
  ])("rejects unconfigured origins and lookalikes: %s", (origin) => {
    vi.stubEnv("SITE_ORIGIN", deploymentOrigin);
    expect(getTrustedPaymentReturnOrigin(origin)).toBeNull();
  });

  it.each([
    "http://deploy.example.test",
    "ftp://deploy.example.test",
    "//deploy.example.test",
    "https://user:password@deploy.example.test",
    "https://attacker.example@deploy.example.test",
    "https://deploy.example.test/",
    "https://deploy.example.test/pay/token",
    "https://deploy.example.test?next=https://attacker.example",
    "https://deploy.example.test#redirect",
    " https://deploy.example.test",
    "https://deploy.example.test\n",
    "not a URL",
    "",
  ])("does not trust an insecure or malformed origin even if configured: %s", (origin) => {
    vi.stubEnv("SITE_ORIGIN", origin);
    expect(getTrustedPaymentReturnOrigin(origin)).toBeNull();
  });

  it.each([
    "https://deploy.example.test/",
    "https://deploy.example.test/pay/token",
    "https://user:password@deploy.example.test",
    "https://deploy.example.test?redirect=1",
    "not a URL",
    "",
  ])("does not derive trusted origins from invalid SITE_ORIGIN values: %s", (configured) => {
    vi.stubEnv("SITE_ORIGIN", configured);
    expect(getTrustedPaymentReturnOrigin(deploymentOrigin)).toBeNull();
    expect(getTrustedPaymentReturnOrigin("https://trueaxishq.com")).toBe("https://trueaxishq.com");
  });

  it("matches a configured HTTPS origin including its exact port", () => {
    const configured = `${deploymentOrigin}:8443`;
    vi.stubEnv("SITE_ORIGIN", configured);
    expect(getTrustedPaymentReturnOrigin(configured)).toBe(configured);
    expect(getTrustedPaymentReturnOrigin(deploymentOrigin)).toBeNull();
  });
});
