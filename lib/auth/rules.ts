/**
 * Password rules, shared by the server (Better Auth) and the sign-in page. Length only, no "must contain a symbol"
 * rules (NIST SP 800-63B): long passphrases are allowed, and passwords found in known breaches are rejected
 * (Have I Been Pwned, checked without sending the password).
 */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;
export const MAX_NAME_LENGTH = 80;
