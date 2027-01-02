import { BRAND_MARK, BRAND_TILE } from "@/lib/brand";
import type { Email } from "./send";

export type CodePurpose = "email-verification" | "forget-password" | "sign-in" | "change-email";

const PURPOSE: Record<CodePurpose, { subject: string; lead: string }> = {
  "email-verification": { subject: "Verify your email for Schemata", lead: "Enter this code to verify your email and finish creating your account:" },
  "forget-password": { subject: "Reset your Schemata password", lead: "Enter this code to set a new password:" },
  "sign-in": { subject: "Your Schemata sign-in code", lead: "Enter this code to sign in:" },
  "change-email": { subject: "Confirm your new email for Schemata", lead: "Enter this code to confirm your new email:" },
};

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const SUPPORT = "#38445a";

/**
 * Plain layout that reads well in every mail app: one heading, the message, a footer. The colours are DESIGN.md's light
 * ones, written out because mail apps don't read CSS variables. No pictures: many apps hide them.
 */
function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:24px;background:#e9eef6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${BRAND_TILE}">
<div style="max-width:480px;margin:0 auto;background:#f7f9fd;border:1px solid #cdd6e4;border-radius:20px;padding:32px">
<p style="margin:0 0 24px"><span style="display:inline-block;background:${BRAND_TILE};color:${BRAND_MARK};border-radius:10px;padding:7px 12px;font-size:15px;font-weight:700">Schemata</span></p>
<h1 style="margin:0 0 12px;font-size:24px;line-height:30px;letter-spacing:-.02em">${escapeHtml(title)}</h1>
${bodyHtml}
</div>
<p style="max-width:480px;margin:16px auto 0;font-size:13px;line-height:1.5;color:#505d72">You received this because this address was entered on schemata.co.in. If that wasn't you, you can ignore this email.</p>
</body></html>`;
}

/** The 6-digit code email (sign-up verification, password reset). */
export function codeEmail(to: string, code: string, purpose: CodePurpose, minutesValid: number): Email {
  const { subject, lead } = PURPOSE[purpose];
  const text = `${lead}\n\n${code}\n\nThe code expires in ${minutesValid} minutes. If you didn't ask for it, you can ignore this email.`;
  const html = layout(
    subject,
    `<p style="margin:0 0 20px;font-size:16px;line-height:1.5;color:${SUPPORT}">${escapeHtml(lead)}</p>
<p style="margin:0 0 20px;padding:16px;background:#d8e0ec;border-radius:14px;text-align:center;font-size:32px;font-weight:700;letter-spacing:8px;font-family:ui-monospace,Menlo,Consolas,monospace">${escapeHtml(code)}</p>
<p style="margin:0;font-size:14px;color:${SUPPORT}">The code expires in ${minutesValid} minutes.</p>`,
  );
  return { to, subject, text, html };
}

/**
 * Sent when someone tries to sign up with an email that already has an account. The sign-up page doesn't say the
 * account exists (that would tell anyone which emails are registered), so the owner learns it here instead.
 */
export function existingAccountEmail(to: string, appUrl: string): Email {
  const subject = "You already have a Schemata account";
  const login = `${appUrl}/login`;
  const text = `Someone (probably you) tried to create a Schemata account with this email, but you already have one.\n\nSign in at ${login} with your password, or with Google or GitHub if they use this email. If you've never set a password, choose "Forgot password?" on that page to set one.\n\nIf this wasn't you, no action is needed.`;
  const html = layout(
    subject,
    `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;color:${SUPPORT}">Someone (probably you) tried to create a Schemata account with this email, but you already have one.</p>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5;color:${SUPPORT}">Sign in with your password, or with Google or GitHub if they use this email. If you've never set a password, choose <strong>Forgot password?</strong> to set one.</p>
<p style="margin:0 0 4px"><a href="${escapeHtml(login)}" style="display:inline-block;background:${BRAND_TILE};color:${BRAND_MARK};text-decoration:none;padding:12px 20px;border-radius:14px;font-size:16px;font-weight:600">Sign in to Schemata</a></p>`,
  );
  return { to, subject, text, html };
}
