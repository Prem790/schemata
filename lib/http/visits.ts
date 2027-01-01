import { createRateLimit } from "@/lib/mcp/rateLimit";

// Limits kept in this process's memory (one web server). They are for one busy visitor, not for a flood.

/** Every page and endpoint together. Opening the gallery takes about 50 requests, so people behind one address fit. */
export const VISITS_PER_MINUTE = 600;
export const takeVisit = createRateLimit({ limit: VISITS_PER_MINUTE, maxAddresses: 50_000, whenFull: "forget" });

/** Repositories we must ask GitHub about: it answers 5,000 questions an hour for the whole site. */
export const takeLookup = createRateLimit({ limit: 60, windowMs: 60 * 60_000, maxAddresses: 50_000, whenFull: "forget" });

/** Votes on maps and answers, also by guests, who can always be "new". */
export const takeVote = createRateLimit({ limit: 30, windowMs: 60 * 60_000, maxAddresses: 50_000, whenFull: "forget" });

/** Guest chats saved to one account; each can be a few megabytes. */
export const takeImport = createRateLimit({ limit: 20, windowMs: 24 * 60 * 60_000, maxAddresses: 50_000, whenFull: "forget" });
