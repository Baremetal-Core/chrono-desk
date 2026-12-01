import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { QuoteService } from "../src/quote.js";

let dir: string;
beforeEach(async () => (dir = await mkdtemp(path.join(tmpdir(), "cd-quote-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const TZ = "Asia/Ho_Chi_Minh";

describe("quote of the day", () => {
  it("fetches once per day, caches it on disk and keeps it while the API fails", async () => {
    let now = Date.parse("2026-12-01T03:00:00Z");
    let calls = 0;
    let answer: () => Response = () => reply([{ q: "Well begun is half done.", a: "Aristotle" }]);
    const fetcher = (async () => (calls++, answer())) as unknown as typeof fetch;
    const q = new QuoteService(dir, fetcher, () => now);
    expect((await q.get(TZ)).en).toEqual({ text: "Well begun is half done.", author: "Aristotle", today: true });
    await q.get(TZ);
    expect(calls).toBe(1);

    // A restarted server reads the cache instead of calling again the same day.
    const again = new QuoteService(dir, fetcher, () => now);
    expect((await again.get(TZ)).en?.author).toBe("Aristotle");
    expect(calls).toBe(1);

    // Next day, rate-limited: the old quote stays (marked not today) and the API is not hammered.
    now += 86_400_000;
    answer = () => reply([{ q: "Too many requests. Obtain an auth key for unlimited access.", a: "zenquotes.io" }]);
    expect((await q.get(TZ)).en).toMatchObject({ author: "Aristotle", today: false });
    await q.get(TZ);
    expect(calls).toBe(2);
  });

  it("returns no quote rather than an error when the API was never reachable", async () => {
    const q = new QuoteService(dir, (async () => reply({}, 503)) as unknown as typeof fetch);
    expect(await q.get(TZ)).toMatchObject({ en: null, credit: { name: "ZenQuotes" } });
  });
});
