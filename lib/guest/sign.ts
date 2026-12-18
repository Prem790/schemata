import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";

/**
 * HMAC signatures for values the server hands to the browser and must trust when they come back
 * (the guest id cookie, a guest's saved results). `purpose` keeps a signature for one use from being valid for another.
 */
export function sign(purpose: string, value: string): string {
  return createHmac("sha256", config.sessionSecret).update(`${purpose}\n${value}`).digest("base64url");
}

/** Constant-time check of a signature made by `sign`. */
export function verifySignature(purpose: string, value: string, signature: string): boolean {
  const expected = Buffer.from(sign(purpose, value));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
