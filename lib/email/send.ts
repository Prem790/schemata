import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { config } from "@/lib/config";
import { reportProblem } from "@/lib/problems";
import { noteEmailFailure, outsideRequest } from "./failures";

export type Email = { to: string; subject: string; text: string; html: string };

// One client per process. Credentials come from AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (the SDK reads them).
const g = globalThis as unknown as { __sesClient?: SESv2Client };

/** True when emails really go out (Amazon SES); otherwise they are only written to the server log (development). */
export function emailConfigured(): boolean {
  return Boolean(config.sesRegion && config.emailFrom);
}

/**
 * Sends one transactional email through Amazon SES. Without SES settings, development prints the email to the
 * server log instead (so codes can be read there), and production refuses, since a sign-up code that silently goes
 * nowhere would lock people out.
 */
export async function sendEmail(email: Email): Promise<void> {
  try {
    await deliver(email);
  } catch (err) {
    noteEmailFailure(); // so the sign-in page can say the email didn't go out
    reportProblem("email", "not sent", err);
    throw err;
  }
}

/** Sends without making the request wait or report the outcome. A failure is logged (without the address). */
export function sendEmailLater(email: Email): void {
  outsideRequest(() => {
    sendEmail(email).catch((err) => console.error(`[email] "${email.subject}" not sent:`, (err as Error).message.replaceAll(email.to, "…")));
  });
}

async function deliver(email: Email): Promise<void> {
  if (!emailConfigured()) {
    if (process.env.NODE_ENV === "production") throw new Error("Email is not configured: set SES_REGION and EMAIL_FROM.");
    console.info(`[email] (not sent: SES not configured) to=${email.to} subject="${email.subject}"\n${email.text}`);
    return;
  }
  g.__sesClient ??= new SESv2Client({ region: config.sesRegion });
  await g.__sesClient.send(
    new SendEmailCommand({
      FromEmailAddress: config.emailFrom,
      Destination: { ToAddresses: [email.to] },
      Content: {
        Simple: {
          Subject: { Data: email.subject, Charset: "UTF-8" },
          Body: { Text: { Data: email.text, Charset: "UTF-8" }, Html: { Data: email.html, Charset: "UTF-8" } },
        },
      },
    }),
  );
}
