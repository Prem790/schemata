import { expect, it } from "vitest";
import { readJson } from "@/lib/http/json";

const post = (body: BodyInit | null) => new Request("http://site.test/", { method: "POST", body, duplex: "half" } as RequestInit);

it("cuts off a body that never says how long it is, without reading it all", async () => {
  let sent = 0;
  const endless = new ReadableStream<Uint8Array>({ pull: (c) => (sent++, c.enqueue(new Uint8Array(1024).fill(97))) });
  expect(await readJson(post(endless), 8192)).toEqual({ tooLarge: true });
  expect(sent).toBeLessThan(20);
});

it("reads JSON up to the limit, and knows an empty body from a broken one", async () => {
  expect(await readJson(post('{"a":"é"}'), 10)).toEqual({ value: { a: "é" } });
  expect(await readJson(post('{"a":"é"}'), 9)).toEqual({ tooLarge: true });
  expect(await readJson(post(null))).toEqual({ value: null, empty: true });
  expect(await readJson(post("{"))).toEqual({ value: null });
});

it("refuses a zero character, but not text that only writes about one", async () => {
  expect(await readJson(post(JSON.stringify({ a: "x\0y" })))).toEqual({ value: null });
  expect(await readJson(post(JSON.stringify({ a: "the \\u0000 character" })))).toEqual({ value: { a: "the \\u0000 character" } });
});
