// A sign-in email that fails to send must be noticed for the request that sent it, so the page can say so.
import { afterEach, describe, expect, it, vi } from "vitest";
import { noteEmailFailure, trackEmailFailures } from "@/lib/email/failures";
import { sendEmail } from "@/lib/email/send";

const email = { to: "a@example.com", subject: "Your code", text: "123456", html: "<p>123456</p>" };

describe("email failures", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("reports a failure noted anywhere inside the request, even after awaits", async () => {
    const { result, emailFailed } = await trackEmailFailures(async () => {
      await new Promise((r) => setTimeout(r, 5));
      await Promise.resolve().then(() => noteEmailFailure());
      return "ok";
    });
    expect(result).toBe("ok");
    expect(emailFailed).toBe(true);
  });

  it("keeps requests apart and ignores notes outside a request", async () => {
    noteEmailFailure(); // no request: nothing to mark, no error
    const [a, b] = await Promise.all([
      trackEmailFailures(async () => noteEmailFailure()),
      trackEmailFailures(async () => "fine"),
    ]);
    expect(a.emailFailed).toBe(true);
    expect(b.emailFailed).toBe(false);
  });

  it("marks the request when sending fails, and not when the email only goes to the log", async () => {
    vi.stubEnv("SES_REGION", "");
    vi.stubEnv("EMAIL_FROM", "");
    vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await trackEmailFailures(() => sendEmail(email))).emailFailed).toBe(false); // development: logged

    vi.stubEnv("NODE_ENV", "production"); // production without SES refuses to pretend
    const run = trackEmailFailures(() => sendEmail(email).catch(() => {}));
    expect((await run).emailFailed).toBe(true);
  });
});
