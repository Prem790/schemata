import { createHash, randomUUID } from "node:crypto";
import type { GuestState } from "@/lib/guest/state";
import { PROMPT_VERSION } from "@/lib/llm/prompts";
import * as store from "./store";

/**
 * Saves a guest's chat (already verified: it came from our server) to a signed-in account as a new conversation.
 * Every version keeps its prompt, design, diagrams and answer; ids are new, and links between versions and between
 * reused diagrams are carried over. Returns the new conversation id, or null for an empty chat.
 */
export async function importGuestChat(userId: string, state: GuestState): Promise<string | null> {
  const versions = [...state.versions].sort((a, b) => a.versionNo - b.versionNo);
  if (!versions.length) return null;

  const first = versions[0];
  const title = (first.spec?.spec.title.trim() || first.prompt.split("\n")[0]).slice(0, 120);
  // The last message's id names this exact chat: saving it twice (a double click, two tabs) gives the same conversation.
  const key = createHash("sha256").update(`${state.guestId}:${versions.at(-1)!.id}`).digest("base64url");
  const { id: conversationId, existing } = await store.importConversation(userId, title, key);
  if (existing) return conversationId;
  const versionIds = new Map<string, string>();
  const diagramIds = new Map<string, string>();

  try {
    for (const v of versions) {
      const created = await store.createVersion(conversationId, v.prompt, v.types, PROMPT_VERSION, v.effectivePrompt);
      versionIds.set(v.id, created.id);
      if (v.spec) {
        const parent = v.spec.parentVersionId ? (versionIds.get(v.spec.parentVersionId) ?? null) : null;
        await store.saveSpec(created.id, { ...v.spec, parentVersionId: parent });
      }
      for (const d of v.diagrams) {
        const id = randomUUID();
        diagramIds.set(d.id, id);
        const source = d.sourceDiagramId ? (diagramIds.get(d.sourceDiagramId) ?? null) : null;
        await store.saveDiagram(created.id, { ...d, id, sourceDiagramId: source, attempts: [] });
      }
      if (v.answer) await store.saveAnswer(created.id, v.answer);
      await store.finishVersion(created.id, {
        status: v.status,
        model: v.model,
        timings: v.timings,
        totalMs: v.totalMs,
        error: v.error,
      });
    }
  } catch (err) {
    // Don't leave half a chat in the account; the browser still has the guest chat and can try again.
    await store.deleteConversation(userId, conversationId).catch(() => {});
    throw err;
  }
  return conversationId;
}
