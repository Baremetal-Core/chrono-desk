import { mkdir, readFile, rename, writeFile, chmod } from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
import { SharedConfigSchema, defaultSharedConfig, type SharedConfig } from "@chrono-desk/shared";

export async function writeAtomic(file: string, data: string, mode = 0o644): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, data, { mode });
  await chmod(tmp, mode);
  await rename(tmp, file);
}

export async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return undefined;
  }
}

export class ConfigStore {
  private config: SharedConfig = defaultSharedConfig();
  private readonly file: string;
  private writing: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "config.json");
  }

  async load(): Promise<SharedConfig> {
    const raw = await readJson(this.file);
    const parsed = SharedConfigSchema.safeParse(raw ?? {});
    this.config = parsed.success ? parsed.data : defaultSharedConfig();
    return this.config;
  }

  get(): SharedConfig {
    return this.config;
  }

  /** Validates and persists; throws a ZodError on invalid input. */
  async set(input: unknown): Promise<SharedConfig> {
    const next = SharedConfigSchema.parse(input);
    const write = this.writing.then(() => writeAtomic(this.file, JSON.stringify(next, null, 2) + "\n"));
    this.writing = write.catch(() => undefined);
    await write;
    this.config = next;
    return next;
  }
}

/** Secrets: the Home Assistant token (env HA_TOKEN wins) and metrics-agent tokens. Values are never exposed. */
export class SecretStore {
  private readonly file: string;
  private token = "";
  private agents: Record<string, string> = {};
  /** Push agents: SHA-256 of each machine's token (the token itself is shown once, never stored). */
  private push: Record<string, string> = {};

  constructor(
    dataDir: string,
    private readonly envToken: string | undefined = process.env.HA_TOKEN,
  ) {
    this.file = path.join(dataDir, "secrets.json");
  }

  async load(): Promise<void> {
    const raw = (await readJson(this.file)) as { haToken?: unknown; agentTokens?: unknown; pushTokens?: unknown } | undefined;
    const p = raw?.pushTokens;
    this.push = p && typeof p === "object" ? (Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === "string")) as Record<string, string>) : {};
    this.token = typeof raw?.haToken === "string" ? raw.haToken : "";
    const a = raw?.agentTokens;
    this.agents = a && typeof a === "object" ? Object.fromEntries(Object.entries(a).filter(([, v]) => typeof v === "string")) as Record<string, string> : {};
  }

  private persist(): Promise<void> {
    return writeAtomic(this.file, JSON.stringify({ haToken: this.token, agentTokens: this.agents, pushTokens: this.push }) + "\n", 0o600);
  }

  getHaToken(): string {
    return this.envToken?.trim() || this.token;
  }

  hasHaToken(): boolean {
    return this.getHaToken().length > 0;
  }

  async setHaToken(token: string): Promise<void> {
    this.token = token;
    await this.persist();
  }

  getAgentToken(deviceId: string): string {
    return this.agents[deviceId] ?? "";
  }

  agentTokenSet(deviceId: string): boolean {
    return !!this.agents[deviceId];
  }

  /** New push-agent token for a machine (replaces the previous one, which stops working). */
  async newPushToken(deviceId: string): Promise<string> {
    const token = `cda_${randomBytes(24).toString("base64url")}`;
    this.push = { ...this.push, [deviceId]: sha256(token) };
    await this.persist();
    return token;
  }

  pushTokenSet(deviceId: string): boolean {
    return !!this.push[deviceId];
  }

  /** The machine a push token belongs to, or null (constant-time comparison of the hashes). */
  pushDevice(token: string): string | null {
    const h = Buffer.from(sha256(token), "hex");
    for (const [id, v] of Object.entries(this.push)) {
      const b = Buffer.from(v, "hex");
      if (b.length === h.length && timingSafeEqual(b, h)) return id;
    }
    return null;
  }

  /** Sets ("" clears) tokens and drops those of devices that no longer exist. */
  async setAgentTokens(patch: Record<string, string>, keep: string[]): Promise<void> {
    const next: Record<string, string> = {};
    for (const id of keep) {
      const v = id in patch ? patch[id]! : this.agents[id];
      if (v) next[id] = v;
    }
    this.agents = next;
    this.push = Object.fromEntries(Object.entries(this.push).filter(([id]) => keep.includes(id)));
    await this.persist();
  }
}
