import { describe, expect, it } from "vitest";
import { savePendingPrompt, takePendingPrompt } from "@/lib/pendingPrompt";

function memoryStore() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe("pending prompt", () => {
  it("keeps a prompt through sign-in and hands it over once", () => {
    const s = memoryStore();
    savePendingPrompt({ prompt: "A library system with loans and fines", types: ["class", "state"] }, s);
    expect(takePendingPrompt(s)).toEqual({ prompt: "A library system with loans and fines", types: ["class", "state"] });
    expect(takePendingPrompt(s)).toBeNull();
  });

  it("drops malformed or tampered values", () => {
    const s = memoryStore();
    s.setItem("schemata:pending-prompt", "{not json");
    expect(takePendingPrompt(s)).toBeNull();
    s.setItem("schemata:pending-prompt", JSON.stringify({ prompt: "x y z long enough", types: ["nonsense"] }));
    expect(takePendingPrompt(s)).toBeNull();
    s.setItem("schemata:pending-prompt", JSON.stringify({ prompt: "   ", types: ["class"] }));
    expect(takePendingPrompt(s)).toBeNull();
  });

  it("works when storage is unavailable", () => {
    expect(takePendingPrompt(null)).toBeNull();
    expect(() => savePendingPrompt({ prompt: "p", types: ["class"] }, null)).not.toThrow();
  });
});
