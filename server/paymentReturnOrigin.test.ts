import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTrustedPaymentReturnOrigin } from "./paymentReturnOrigin";

const deploymentOrigin = "https://170-9-227-176.sslip.io";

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
    "https://170-9-227-177.sslip.io",
    "https://sslip.io",
    "https://attacker.sslip.io",
    "https://subdomain.170-9-227-176.sslip.io",
    "https://170-9-227-176.sslip.io.attacker.example",
    "https://170-9-227-176.sslip.io:8443",
    "http://170-9-227-176.sslip.io",
    "https://attacker.example",
    "https://trueaxishq.com.attacker.example",
    "https://manus.computer.attacker.example",
    "https://manus.computer",
  ])("rejects unconfigured origins and lookalikes: %s", (origin) => {
    vi.stubEnv("SITE_ORIGIN", deploymentOrigin);
    expect(getTrustedPaymentReturnOrigin(origin)).toBeNull();
  });

  it.each([
    "http://170-9-227-176.sslip.io",
    "ftp://170-9-227-176.sslip.io",
    "//170-9-227-176.sslip.io",
    "https://user:password@170-9-227-176.sslip.io",
    "https://attacker.example@170-9-227-176.sslip.io",
    "https://170-9-227-176.sslip.io/",
    "https://170-9-227-176.sslip.io/pay/token",
    "https://170-9-227-176.sslip.io?next=https://attacker.example",
    "https://170-9-227-176.sslip.io#redirect",
    " https://170-9-227-176.sslip.io",
    "https://170-9-227-176.sslip.io\n",
    "not a URL",
    "",
  ])("does not trust an insecure or malformed origin even if configured: %s", (origin) => {
    vi.stubEnv("SITE_ORIGIN", origin);
    expect(getTrustedPaymentReturnOrigin(origin)).toBeNull();
  });

  it.each([
    "https://170-9-227-176.sslip.io/",
    "https://170-9-227-176.sslip.io/pay/token",
    "https://user:password@170-9-227-176.sslip.io",
    "https://170-9-227-176.sslip.io?redirect=1",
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
