import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "./rules";

/** Browser side of Better Auth: talks to /api/auth on the same site. */
export const authClient = createAuthClient({ basePath: "/api/auth", plugins: [emailOTPClient()] });

/**
 * A readable message for a failed sign-in call or an OAuth error (?error=<code> on /login). Never says whether an
 * email has an account.
 */
export function authErrorMessage(code: string | undefined, status?: number): string {
  if (code === "ACCOUNT_LIMIT") return "Too many tries for this account. Wait 15 minutes, use “Forgot password?”, or continue with Google or GitHub.";
  if (code === "EMAIL_LIMIT") return "We've sent several emails already. Use the latest code, or try again in an hour.";
  if (status === 429) return "Too many attempts. Wait a minute and try again.";
  switch ((code ?? "").toLowerCase()) {
    case "invalid_email_or_password":
      return "Wrong email or password.";
    case "invalid_email":
      return "Enter a valid email address.";
    case "password_too_short":
      return `Use at least ${MIN_PASSWORD_LENGTH} characters. A few words together make a good password.`;
    case "password_too_long":
      return `That password is too long (${MAX_PASSWORD_LENGTH} characters at most).`;
    case "password_compromised":
      return "This password has appeared in a data breach (we check without sending your password). Please choose a different one.";
    case "invalid_otp":
      return "That code isn't right. Check the latest email and try again.";
    case "otp_expired":
      return "That code has expired. Send a new one.";
    case "too_many_attempts":
      return "Too many wrong codes. Send a new code and try again.";
    case "account_not_linked":
    case "unable_to_link_account":
      return "We couldn't connect that sign-in to your account: either the provider hasn't verified that email, or an account with this email was created but never confirmed. Use “Forgot password?” with that email to confirm it, then try again.";
    case "email_not_found":
      return "Your account there doesn't share an email address with us. Add a verified email to it, or sign up with email.";
    case "access_denied":
      return "Sign-in was cancelled.";
    case "email_not_sent":
      return "We couldn't send the email with your code. Try again in a minute.";
    default:
      return "Something went wrong. Please try again.";
  }
}
