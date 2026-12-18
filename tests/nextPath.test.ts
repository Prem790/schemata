import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/nextPath";

describe("where to go after signing in", () => {
  it("keeps paths on this site", () => {
    expect(safeNext("/")).toBe("/");
    expect(safeNext("/chat")).toBe("/chat");
    expect(safeNext("/chat?c=123")).toBe("/chat?c=123");
  });
  it("goes to the chats when nothing (or nothing safe) is given", () => {
    expect(safeNext(null)).toBe("/chat");
    expect(safeNext("")).toBe("/chat");
    expect(safeNext("https://evil.example")).toBe("/chat");
    expect(safeNext("//evil.example")).toBe("/chat");
    expect(safeNext("/\\evil.example")).toBe("/chat");
    expect(safeNext("javascript:alert(1)")).toBe("/chat");
  });
  it("never loops back to a sign-in page", () => {
    expect(safeNext("/login")).toBe("/chat");
    expect(safeNext("/signup?next=/")).toBe("/chat");
  });
});
