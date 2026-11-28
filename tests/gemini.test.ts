import { describe, expect, it } from "vitest";
import { describeGeminiError } from "@/lib/llm/gemini";

describe("describeGeminiError", () => {
  it("extracts status and message from the SDK's JSON error text", () => {
    const err = Object.assign(
      new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'),
      {},
    );
    expect(describeGeminiError(err)).toEqual({ status: 503, message: "This model is currently experiencing high demand." });
  });
  it("keeps plain messages", () => {
    expect(describeGeminiError(new Error("timed out"))).toEqual({ status: undefined, message: "timed out" });
  });
});
