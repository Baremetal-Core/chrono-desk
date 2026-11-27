import type { HaEntity, HaStatus } from "@chrono-desk/shared";
import type { ConfigStore, SecretStore } from "./config.js";

export const SWITCHABLE_DOMAINS = [
  "switch",
  "light",
  "fan",
  "input_boolean",
  "scene",
  "script",
  "climate",
  "media_player",
] as const;

const STATES_TTL_MS = 2000;
const TIMEOUT_MS = 4000;

interface HaState {
  entity_id: string;
  state: string;
  attributes?: { friendly_name?: string };
}

export class HaError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

export const domainOf = (id: string) => id.split(".")[0] ?? "";

export function describeHttp(status: number): string {
  if (status === 401 || status === 403) return `HTTP ${status}: the access token was refused`;
  if (status === 404) return "HTTP 404: Home Assistant API not found (check the URL)";
  return `HTTP ${status}`;
}

export function toEntity(s: HaState): HaEntity {
  return { id: s.entity_id, name: s.attributes?.friendly_name || s.entity_id, domain: domainOf(s.entity_id), state: s.state };
}

export function filterSwitchable(states: HaState[]): HaEntity[] {
  return states
    .filter((s) => (SWITCHABLE_DOMAINS as readonly string[]).includes(domainOf(s.entity_id)))
    .map(toEntity)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export class HaService {
  private cache: { at: number; states: HaState[] } | null = null;
  private pending: Promise<HaState[]> | null = null;
  private readonly switching = new Set<string>();

  constructor(
    private readonly config: ConfigStore,
    private readonly secrets: SecretStore,
    private readonly now: () => number = Date.now,
  ) {}

  private conn() {
    const url = this.config.get().ha.url.replace(/\/+$/, "");
    const token = this.secrets.getHaToken();
    return url && token ? { url, token } : null;
  }

  invalidate(): void {
    this.cache = null;
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const c = this.conn();
    if (!c) throw new HaError("Home Assistant is not configured", 400);
    let res: Response;
    try {
      res = await fetch(`${c.url}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${c.token}`,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new HaError(timeout ? "Home Assistant did not respond (timeout)" : "Home Assistant is unreachable");
    }
    if (!res.ok) throw new HaError(describeHttp(res.status));
    return res.json().catch(() => null);
  }

  private async states(): Promise<HaState[]> {
    if (this.cache && this.now() - this.cache.at < STATES_TTL_MS) return this.cache.states;
    this.pending ??= (this.request("GET", "/api/states") as Promise<HaState[]>)
      .then((states) => {
        if (!Array.isArray(states)) throw new HaError("unexpected response from Home Assistant");
        this.cache = { at: this.now(), states };
        return states;
      })
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  async status(): Promise<HaStatus> {
    const ha = this.config.get().ha;
    const tokenSet = this.secrets.hasHaToken();
    const configured = ha.url.length > 0 && tokenSet;
    if (!configured) return { configured, tokenSet, error: null, entities: [] };
    try {
      const byId = new Map((await this.states()).map((s) => [s.entity_id, s]));
      const entities = ha.entities.map((id) => {
        const s = byId.get(id);
        return s ? toEntity(s) : { id, name: id, domain: domainOf(id), state: "unavailable" };
      });
      return { configured, tokenSet, error: null, entities };
    } catch (err) {
      const entities = ha.entities.map((id) => ({ id, name: id, domain: domainOf(id), state: "unavailable" }));
      return { configured, tokenSet, error: err instanceof Error ? err.message : "unknown error", entities };
    }
  }

  async listEntities(): Promise<HaEntity[]> {
    return filterSwitchable(await this.states());
  }

  async toggle(entityId: string): Promise<void> {
    if (!this.config.get().ha.entities.includes(entityId)) throw new HaError("entity is not in the configured list", 400);
    if (this.switching.has(entityId)) throw new HaError("a switch on this entity is already in progress", 409);
    this.switching.add(entityId);
    try {
      const domain = domainOf(entityId);
      let service = "toggle";
      if (domain === "scene" || domain === "script") service = "turn_on";
      else if (domain === "climate" || domain === "media_player") {
        const current = (await this.states()).find((s) => s.entity_id === entityId)?.state;
        service = current && current !== "off" ? "turn_off" : "turn_on";
      }
      await this.request("POST", `/api/services/${domain}/${service}`, { entity_id: entityId });
      this.invalidate();
    } finally {
      this.switching.delete(entityId);
    }
  }
}
