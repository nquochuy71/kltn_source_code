import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildSePayQrUrl, getSePayTestConfig, verifySePayApiKey } from "../bank-transfer-config";

const webhookKey = "0123456789abcdef0123456789abcdef";
const configuredEnvironment = {
  SEPAY_TEST_ENABLED: "true",
  SEPAY_TEST_BANK: "MBBank",
  SEPAY_TEST_ACCOUNT_NUMBER: "0123456789",
  SEPAY_TEST_ACCOUNT_HOLDER: "CONG TY TEST & DEMO",
  SEPAY_TEST_WEBHOOK_API_KEY: webhookKey,
};
const paymentCode = "KL0123456789ABCDEF";

describe("SePay TEST configuration", () => {
  it("requires explicit opt-in and returns only the test configuration", () => {
    expect(getSePayTestConfig(configuredEnvironment)).toEqual({
      environment: "TEST",
      bankName: "MBBank",
      accountNumber: "0123456789",
      holderName: "CONG TY TEST & DEMO",
      apiKey: webhookKey,
    });
  });

  it.each([undefined, "false", "1", "TRUE", "live"])("does not enable bank writes for %s", (enabled) => {
    expect(() => getSePayTestConfig({ ...configuredEnvironment, SEPAY_TEST_ENABLED: enabled })).toThrow();
  });

  it.each([
    "SEPAY_TEST_BANK",
    "SEPAY_TEST_ACCOUNT_NUMBER",
    "SEPAY_TEST_WEBHOOK_API_KEY",
  ])("fails closed when the required setting %s is missing", (setting) => {
    const incomplete: Record<string, string | undefined> = { ...configuredEnvironment };
    delete incomplete[setting];
    expect(() => getSePayTestConfig(incomplete)).toThrow();
    expect(() => getSePayTestConfig({ ...configuredEnvironment, [setting]: "" })).toThrow();
  });

  it("does not accept a weak webhook key or silently use Payment Gateway credentials", () => {
    expect(() => getSePayTestConfig({ ...configuredEnvironment, SEPAY_TEST_WEBHOOK_API_KEY: "short-key" })).toThrow();
    expect(() => getSePayTestConfig({
      ...configuredEnvironment,
      SEPAY_TEST_WEBHOOK_API_KEY: undefined,
      SEPAY_MERCHANT_ID: "SP-TEST-DEMO",
      SEPAY_SECRET_KEY: webhookKey,
    })).toThrow();
  });

  it("uses a clearly marked test holder when no display name was configured", () => {
    expect(getSePayTestConfig({ ...configuredEnvironment, SEPAY_TEST_ACCOUNT_HOLDER: undefined }).holderName)
      .toBe("TAI KHOAN THU NGHIEM");
  });

  it.each(["OCB", "KienLongBank", "MSB", "BIDV", "VietinBank", "https://attacker.example"])(
    "does not silently support a bank requiring unimplemented routing rules: %s",
    (bankName) => {
      expect(() => getSePayTestConfig({ ...configuredEnvironment, SEPAY_TEST_BANK: bankName })).toThrow();
    },
  );

  it.each(["MBBank", "Vietcombank", "Techcombank", "TPBank", "ACB"])("supports the test bank %s", (bankName) => {
    expect(getSePayTestConfig({ ...configuredEnvironment, SEPAY_TEST_BANK: bankName }).bankName).toBe(bankName);
  });

  it.each([`${webhookKey} `, ` ${webhookKey}`, `${webhookKey}\n`, "x".repeat(257)])(
    "rejects invalid server-key whitespace and excessive length",
    (apiKey) => {
      expect(() => getSePayTestConfig({ ...configuredEnvironment, SEPAY_TEST_WEBHOOK_API_KEY: apiKey })).toThrow();
    },
  );
});

describe("SePay TEST QR URL", () => {
  it("pins the documented image endpoint and escapes parameters without exposing the webhook secret", () => {
    const config = getSePayTestConfig(configuredEnvironment);
    const qrUrl = buildSePayQrUrl(config, { code: paymentCode, amount: "10000000" });
    const parsed = new URL(qrUrl);
    expect(parsed.origin).toBe("https://vietqr.app");
    expect(parsed.pathname).toBe("/img");
    expect(parsed.searchParams.get("acc")).toBe("0123456789");
    expect(parsed.searchParams.get("bank")).toBe("MBBank");
    expect(parsed.searchParams.get("amount")).toBe("10000000");
    expect(parsed.searchParams.get("des")).toContain(paymentCode);
    expect(parsed.searchParams.get("holder")).toBe("CONG TY TEST & DEMO");
    expect(parsed.searchParams.has("DEMO")).toBe(false);
    expect(qrUrl).not.toContain(webhookKey);
    expect(parsed.searchParams.has("apiKey")).toBe(false);
  });

  it.each(["1000", "499000000"])("supports the documented Test mode boundary of %s VND", (amount) => {
    const url = new URL(buildSePayQrUrl(getSePayTestConfig(configuredEnvironment), { code: paymentCode, amount }));
    expect(url.searchParams.get("amount")).toBe(amount);
  });

  it.each(["0", "999", "499000001", "-1000", "1000.5", "1e6", "1000&des=OTHER"])(
    "rejects QR amounts outside Test mode bounds or malformed values: %s",
    (amount) => {
      expect(() => buildSePayQrUrl(getSePayTestConfig(configuredEnvironment), { code: paymentCode, amount })).toThrow();
    },
  );

  it.each(["INV-2026-000001", "KL0123456789ABCDE", `${paymentCode}0`, `${paymentCode}&amount=1`])(
    "rejects unissued or malformed QR correlation codes: %s",
    (code) => {
      expect(() => buildSePayQrUrl(getSePayTestConfig(configuredEnvironment), { code, amount: "10000000" })).toThrow();
    },
  );
});

describe("SePay API-key authentication", () => {
  it("accepts the documented Authorization: Apikey header", () => {
    expect(verifySePayApiKey(`Apikey ${webhookKey}`, webhookKey)).toBe(true);
  });

  it.each([
    null,
    "",
    webhookKey,
    `Bearer ${webhookKey}`,
    "Apikey wrong-key",
    `Apikey ${"f".repeat(webhookKey.length)}`,
    `Apikey ${webhookKey.toUpperCase()}`,
    `Apikey ${webhookKey}extra`,
    `Apikey ${webhookKey} another-value`,
  ])("rejects missing, incorrect or malformed credentials without throwing: %s", (header) => {
    expect(() => verifySePayApiKey(header, webhookKey)).not.toThrow();
    expect(verifySePayApiKey(header, webhookKey)).toBe(false);
  });

  it("cannot authenticate with an empty server key", () => {
    expect(verifySePayApiKey("Apikey ", "")).toBe(false);
  });
});
