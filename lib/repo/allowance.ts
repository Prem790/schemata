import { clientNetwork } from "@/lib/http/clientIp";
import { takeLookup } from "@/lib/http/visits";

/** One visitor's share of our GitHub allowance, for checkRepo. No limit in development, where everyone is one address. */
export function lookupAllowance(req: Request): () => boolean {
  return () => process.env.NODE_ENV !== "production" || takeLookup(clientNetwork(req)).ok;
}
