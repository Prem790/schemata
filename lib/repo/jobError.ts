export const JOB_FAILED = "The analysis didn't finish. Try again; it won't count against your allowance.";

/** Why a map didn't get made, in words for visitors. The worker's own text can name internal addresses, so it stays inside. */
export function jobError(error: string | null | undefined): string {
  if (error && /^(This repository (is|has)|GitHub refused access) /.test(error)) return error;
  if (error && /github|rate limit/i.test(error) && /busy|rate limit|try again/i.test(error)) return "GitHub is busy right now. Try again in a few minutes.";
  return JOB_FAILED;
}
