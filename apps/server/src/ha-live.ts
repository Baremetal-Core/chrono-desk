/**
 * Home Assistant WebSocket subscription: one connection for the whole server, fanned out to displays over SSE.
 * Reconnects with bounded exponential backoff (1 s … 60 s, with jitter) and detects half-open connections with
 * ping/pong. While it is not connected, callers fall back to the REST API.
 */

export interface HaState {
  entity_id: string;
  state: string;
  attributes?: Record<string, unknown> & { friendly_name?: string };
  last_changed?: string;
}

type Logger = { warn: (o: unknown, m?: string) => void; info: (o: unknown, m?: string) => void };
type WsCtor = new (url: string) => WebSocket;
/** "all" after a (re)connect or disconnect; otherwise the entity ids that changed. */
export type ChangeListener = (changed: ReadonlySet<string> | "all") => void;

const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 60_000;
const PING_EVERY_MS = 30_000;
const PONG_TIMEOUT_MS = 10_000;

export class HaLive {
  private ws: WebSocket | null = null;
  private states = new Map<string, HaState>();
  private connected = false;
  private stopped = true;
  private retry = RETRY_MIN_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private pongDue = 0;
  private nextId = 1;
  private statesId = 0;
  private readonly calls = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  lastError: string | null = null;

  constructor(
    private readonly conn: () => { url: string; token: string } | null,
    private readonly onChange: ChangeListener,
    private readonly log: Logger,
    private readonly WS: WsCtor = globalThis.WebSocket as unknown as WsCtor,
    private readonly retryMinMs = RETRY_MIN_MS,
  ) {}

  /** Current states, or null while not subscribed. */
  snapshot(): HaState[] | null {
    return this.connected ? [...this.states.values()] : null;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.teardown();
  }

  /** One request/response command (e.g. recorder statistics). Fails when not connected. */
  call<T = unknown>(msg: Record<string, unknown>, timeoutMs = 10_000): Promise<T> {
    if (!this.connected || !this.ws) return Promise.reject(new Error("Home Assistant live connection is down"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.calls.delete(id);
        reject(new Error("Home Assistant did not answer in time"));
      }, timeoutMs);
      this.calls.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.send({ ...msg, id });
    });
  }

  private failCalls() {
    for (const [id, c] of this.calls) {
      clearTimeout(c.timer);
      c.reject(new Error("Home Assistant live connection closed"));
      this.calls.delete(id);
    }
  }

  /** Reconnect now, e.g. after the URL or token changed. */
  restart(): void {
    this.teardown();
    this.retry = this.retryMinMs;
    this.lastError = null;
    if (!this.stopped) this.connect();
  }

  private teardown() {
    clearTimeout(this.reconnectTimer);
    clearInterval(this.pingTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    }
    this.setConnected(false);
  }

  private setConnected(v: boolean) {
    if (this.connected === v) return;
    this.connected = v;
    if (!v) {
      this.states.clear();
      this.failCalls();
    }
    this.onChange("all");
  }

  private schedule() {
    if (this.stopped || this.reconnectTimer) return;
    const delay = this.retry * (0.8 + Math.random() * 0.4);
    this.retry = Math.min(this.retry * 2, RETRY_MAX_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      this.connect();
    }, delay);
  }

  private send(msg: Record<string, unknown>) {
    try {
      this.ws?.send(JSON.stringify(msg));
    } catch {
      /* the close handler reconnects */
    }
  }

  private connect() {
    const c = this.conn();
    if (!c || this.stopped) return; // restart() is called when Home Assistant gets configured
    const url = `${c.url.replace(/^http/i, "ws").replace(/\/+$/, "")}/api/websocket`;
    let ws: WebSocket;
    try {
      ws = new this.WS(url);
    } catch (err) {
      this.lastError = "invalid Home Assistant URL";
      this.log.warn({ err: String(err) }, "home assistant websocket failed");
      return this.schedule();
    }
    this.ws = ws;
    this.nextId = 1;
    ws.onmessage = (ev) => {
      let msg: any;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      for (const m of Array.isArray(msg) ? msg : [msg]) this.handle(m, c.token);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      clearInterval(this.pingTimer);
      this.setConnected(false);
      this.schedule();
    };
    ws.onerror = () => {
      /* followed by close */
    };
  }

  private handle(m: any, token: string) {
    switch (m?.type) {
      case "auth_required":
        return this.send({ type: "auth", access_token: token });
      case "auth_invalid":
        this.lastError = "the access token was refused";
        this.retry = RETRY_MAX_MS;
        this.log.warn({}, "home assistant websocket: token refused");
        return this.ws?.close();
      case "auth_ok":
        this.statesId = this.nextId++;
        this.send({ id: this.statesId, type: "get_states" });
        this.send({ id: this.nextId++, type: "subscribe_events", event_type: "state_changed" });
        clearInterval(this.pingTimer);
        this.pongDue = 0;
        this.pingTimer = setInterval(() => this.ping(), PING_EVERY_MS);
        return;
      case "result": {
        const call = this.calls.get(m.id);
        if (call) {
          this.calls.delete(m.id);
          clearTimeout(call.timer);
          if (m.success) call.resolve(m.result);
          else call.reject(new Error(m.error?.message ?? "Home Assistant refused the request"));
          return;
        }
        if (m.id === this.statesId && m.success && Array.isArray(m.result)) {
          this.states = new Map((m.result as HaState[]).map((s) => [s.entity_id, s]));
          this.retry = this.retryMinMs;
          this.lastError = null;
          if (this.connected) this.onChange("all");
          else this.setConnected(true);
        }
        return;
      }
      case "event": {
        const d = m.event?.data;
        if (!this.connected || typeof d?.entity_id !== "string") return;
        if (d.new_state) this.states.set(d.entity_id, d.new_state as HaState);
        else this.states.delete(d.entity_id);
        return this.onChange(new Set([d.entity_id]));
      }
      case "pong":
        this.pongDue = 0;
        return;
    }
  }

  private ping() {
    if (this.pongDue && Date.now() > this.pongDue) {
      this.log.warn({}, "home assistant websocket: no pong, reconnecting");
      return this.ws?.close();
    }
    this.pongDue = Date.now() + PONG_TIMEOUT_MS;
    this.send({ id: this.nextId++, type: "ping" });
  }
}
