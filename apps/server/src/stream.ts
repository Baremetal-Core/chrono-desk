import type { ServerResponse } from "node:http";

const MAX_CLIENTS = 64;
const HEARTBEAT_MS = 25_000;

/**
 * Server-Sent Events fan-out (`GET /api/stream`). Displays get pushed Home Assistant states and shared-config
 * changes instead of polling. A comment line every 25 s keeps proxies from closing idle connections, and the
 * `retry` hint makes browsers reconnect after 5 s if the stream drops.
 */
export class Hub {
  private readonly clients = new Set<ServerResponse>();
  private heartbeat: ReturnType<typeof setInterval> | undefined;

  get size(): number {
    return this.clients.size;
  }

  /** Takes over a raw response. Returns false when the hub is full (caller replies 503). */
  add(res: ServerResponse, initial: { event: string; data: unknown }[] = []): boolean {
    for (const c of this.clients) if (c.destroyed) this.clients.delete(c);
    if (res.destroyed) return true;
    if (this.clients.size >= MAX_CLIENTS) return false;
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 5000\n\n");
    for (const m of initial) res.write(frame(m.event, m.data));
    this.clients.add(res);
    res.on("close", () => this.clients.delete(res));
    this.heartbeat ??= setInterval(() => this.broadcastRaw(": ping\n\n"), HEARTBEAT_MS);
    return true;
  }

  send(event: string, data: unknown): void {
    if (this.clients.size) this.broadcastRaw(frame(event, data));
  }

  close(): void {
    clearInterval(this.heartbeat);
    this.heartbeat = undefined;
    for (const c of this.clients) c.end();
    this.clients.clear();
  }

  private broadcastRaw(chunk: string) {
    for (const c of this.clients) {
      if (c.destroyed || c.writableEnded) this.clients.delete(c);
      else c.write(chunk);
    }
  }
}

const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
