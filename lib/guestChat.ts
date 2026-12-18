/**
 * A guest's chats, kept in sessionStorage: they survive reloads and the sign-in redirects in this tab, and are gone
 * when the tab closes. Each chat holds what the screen shows (its turns) and the server's signed token for it
 * (for follow-ups, and for saving the chat to an account after sign-in).
 */
import type { Turn } from "@/lib/useGenerationStream";

const KEY = "schemata:guest-chats";
/** The single-chat format used before guests could keep several chats. */
const OLD_KEY = "schemata:guest-chat";

export type GuestChatEntry = { id: string; title: string; turns: Turn[]; token: string | null; updatedAt: number };
export type GuestChats = { chats: GuestChatEntry[]; activeId: string | null };

const EMPTY: GuestChats = { chats: [], activeId: null };

/** A chat's name: the latest designed system, else the start of its first message. */
export function guestChatTitle(turns: Turn[]): string {
  const spec = [...turns].reverse().find((t) => t.stream.spec)?.stream.spec?.title;
  return (spec ?? turns[0]?.prompt.split("\n")[0] ?? "New chat").slice(0, 80);
}

export function saveGuestChats(value: GuestChats): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Too big for this browser's storage: keep the tokens (enough to save the chats after sign-in), drop the screens.
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ ...value, chats: value.chats.map((c) => ({ ...c, turns: [] })) }));
    } catch {
      /* storage blocked */
    }
  }
}

export function loadGuestChats(): GuestChats {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw) as Partial<GuestChats>;
      if (!Array.isArray(data.chats)) return EMPTY;
      const chats = data.chats.filter((c) => c && typeof c.id === "string" && Array.isArray(c.turns));
      return { chats, activeId: typeof data.activeId === "string" ? data.activeId : null };
    }
    // One chat saved in the older format: carry it over.
    const old = sessionStorage.getItem(OLD_KEY);
    if (old) {
      sessionStorage.removeItem(OLD_KEY);
      const data = JSON.parse(old) as { turns?: Turn[]; token?: string | null };
      if (Array.isArray(data.turns) && (data.turns.length || data.token)) {
        const id = crypto.randomUUID();
        const chat = { id, title: guestChatTitle(data.turns), turns: data.turns, token: data.token ?? null, updatedAt: Date.now() };
        return { chats: [chat], activeId: id };
      }
    }
  } catch {
    /* unreadable: start empty */
  }
  return EMPTY;
}

export function clearGuestChats(): void {
  try {
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(OLD_KEY);
  } catch {
    /* storage blocked */
  }
}
