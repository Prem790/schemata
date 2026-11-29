import { describe, expect, it } from "vitest";
import { splitAnswer } from "@/components/AnswerText";

describe("answer formatting", () => {
  it("splits bullets that the model ran together on one line", () => {
    const text = "The timing diagram shows the loop. - `Feed` streams at `@0`. - `Gateway` normalizes at `@10`. - Finally the UI refreshes.";
    expect(splitAnswer(text)).toEqual([
      { kind: "p", text: "The timing diagram shows the loop." },
      { kind: "li", text: "`Feed` streams at `@0`." },
      { kind: "li", text: "`Gateway` normalizes at `@10`." },
      { kind: "li", text: "Finally the UI refreshes." },
    ]);
  });
  it("keeps normal lines and hyphens inside sentences", () => {
    expect(splitAnswer("Low-latency path.\n- one\n- two")).toEqual([
      { kind: "p", text: "Low-latency path." },
      { kind: "li", text: "one" },
      { kind: "li", text: "two" },
    ]);
  });
});
