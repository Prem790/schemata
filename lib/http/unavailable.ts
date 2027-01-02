import { reportProblem } from "@/lib/problems";

const MESSAGE = "Something on our side isn't answering. Try again in a minute.";

/** Runs an endpoint; if it breaks (usually the database is down), the answer is readable instead of empty. */
export function orUnavailable<A extends unknown[]>(
  handler: (...args: A) => Promise<Response>,
  answer: (message: string) => Response = (message) => Response.json({ error: { code: "unavailable", message } }, { status: 503 }),
): (...args: A) => Promise<Response> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (err) {
      reportProblem("database", "an endpoint failed", err);
      return answer(MESSAGE);
    }
  };
}
