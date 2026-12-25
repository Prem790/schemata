import { expect, it } from "vitest";
import { publicRepoRequest } from "@/lib/repo/publicCache";
const check = (
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
) =>
  publicRepoRequest(
    new Request("http://localhost" + path, {
      method,
      headers: { accept: "text/html", ...headers },
    }),
  );
it("limits shared caching to anonymous canonical repository documents", () => {
  expect(check("/org/project")).toEqual({ owner: "org", name: "project" });
  expect(check("/r/chat/project")).toBeTruthy();
  for (const path of [
    "/chat/foo",
    "/api/session",
    "/org/project?x=1",
    "/org/project.git",
    "/r/org/project",
    "/s/token",
  ])
    expect(check(path)).toBeNull();
  for (const key of [
    "authorization",
    "cookie",
    "rsc",
    "next-action",
    "next-url",
    "next-router-state-tree",
    "next-router-prefetch",
  ])
    expect(check("/org/project", { [key]: "1" })).toBeNull();
  expect(check("/org/project", {}, "POST")).toBeNull();
});
