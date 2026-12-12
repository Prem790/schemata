import { afterEach, describe, expect, it, vi } from "vitest";
import { codeEmail, existingAccountEmail } from "@/lib/email/templates";

describe("sign-in emails", () => {
  it("puts the code in the text and HTML versions, with the right subject", () => {
    const e = codeEmail("a@example.com", "482913", "forget-password", 10);
    expect(e.to).toBe("a@example.com");
    expect(e.subject).toBe("Reset your Schemata password");
    expect(e.text).toContain("482913");
    expect(e.html).toContain("482913");
    expect(e.text).toContain("10 minutes");
    expect(codeEmail("a@example.com", "000111", "email-verification", 10).subject).toMatch(/verify your email/i);
  });

  it("points an existing user to sign in or reset, without a code", () => {
    const e = existingAccountEmail("a@example.com", "https://schemata.co.in");
    expect(e.text).toContain("https://schemata.co.in/login");
    expect(e.text).toMatch(/Forgot password/);
    expect(e.text).not.toMatch(/\b\d{6}\b/);
  });
});

describe("sending", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    vi.restoreAllMocks();
  });

  it("writes the email to the server log in development when SES isn't set up", async () => {
    delete process.env.SES_REGION;
    delete process.env.EMAIL_FROM;
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const { emailConfigured, sendEmail } = await import("@/lib/email/send");
    expect(emailConfigured()).toBe(false);
    await sendEmail(codeEmail("dev@example.com", "123456", "email-verification", 10));
    expect(log.mock.calls[0][0]).toContain("123456");
  });

  it("refuses in production when SES isn't set up, instead of silently dropping the code", async () => {
    delete process.env.SES_REGION;
    vi.stubEnv("NODE_ENV", "production");
    const { sendEmail } = await import("@/lib/email/send");
    await expect(sendEmail(codeEmail("x@example.com", "123456", "email-verification", 10))).rejects.toThrow(/SES_REGION/);
    vi.unstubAllEnvs();
  });
});
