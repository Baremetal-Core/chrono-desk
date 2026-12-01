import { readFile } from "node:fs/promises";
import path from "node:path";
import type { QuotePayload } from "@chrono-desk/shared";
import { writeAtomic } from "./config.js";

const SOURCE = "https://zenquotes.io/api/today";
const RETRY_MS = 30 * 60_000;

/**
 * English quote of the day from ZenQuotes (free tier: attribution required, see /api/quote `credit`). Fetched by the
 * server at most once per day (and every 30 min after a failure), cached in quote-cache.json so a restart or an
 * offline day shows the last one. Displays never call the API themselves.
 */
export class QuoteService {
  private readonly file: string;
  private cache: { day: string; text: string; author: string } | null = null;
  private loaded = false;
  private failedAt = 0;
  private inflight: Promise<void> | null = null;

  constructor(
    dataDir: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    this.file = path.join(dataDir, "quote-cache.json");
  }

  private today(tz: string): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(this.now());
  }

  async get(tz: string): Promise<QuotePayload> {
    if (!this.loaded) {
      this.loaded = true;
      try {
        const j = JSON.parse(await readFile(this.file, "utf8"));
        if (typeof j?.day === "string" && typeof j?.text === "string" && typeof j?.author === "string") this.cache = j;
      } catch {
        /* no cache yet */
      }
    }
    const day = this.today(tz);
    if (this.cache?.day !== day && this.now() - this.failedAt > RETRY_MS) {
      this.inflight ??= this.refresh(day).finally(() => (this.inflight = null));
      await this.inflight;
    }
    const c = this.cache;
    return { en: c ? { text: c.text, author: c.author, today: c.day === day } : null, credit: { name: "ZenQuotes", url: "https://zenquotes.io/" } };
  }

  private async refresh(day: string): Promise<void> {
    try {
      const r = await this.fetcher(SOURCE, { signal: AbortSignal.timeout(20_000), redirect: "error", headers: { accept: "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = await r.text();
      if (body.length > 20_000) throw new Error("response too large");
      const q = (JSON.parse(body) as { q?: unknown; a?: unknown }[])[0];
      const text = typeof q?.q === "string" ? q.q.trim().slice(0, 400) : "";
      const author = typeof q?.a === "string" ? q.a.trim().slice(0, 80) : "";
      // ZenQuotes answers rate-limited requests with a quote that says so; never show that.
      if (!text || /too many requests|zenquotes\.io/i.test(text)) throw new Error("no quote in response");
      this.cache = { day, text, author };
      await writeAtomic(this.file, JSON.stringify(this.cache) + "\n").catch(() => undefined);
    } catch {
      this.failedAt = this.now();
    }
  }
}
