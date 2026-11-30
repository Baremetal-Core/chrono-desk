import { mkdir, readFile, rename, writeFile, chmod } from "node:fs/promises";
import path from "node:path";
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

  constructor(
    dataDir: string,
    private readonly envToken: string | undefined = process.env.HA_TOKEN,
  ) {
    this.file = path.join(dataDir, "secrets.json");
  }

  async load(): Promise<void> {
    const raw = (await readJson(this.file)) as { haToken?: unknown; agentTokens?: unknown } | undefined;
    this.token = typeof raw?.haToken === "string" ? raw.haToken : "";
    const a = raw?.agentTokens;
    this.agents = a && typeof a === "object" ? Object.fromEntries(Object.entries(a).filter(([, v]) => typeof v === "string")) as Record<string, string> : {};
  }

  private persist(): Promise<void> {
    return writeAtomic(this.file, JSON.stringify({ haToken: this.token, agentTokens: this.agents }) + "\n", 0o600);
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

  /** Sets ("" clears) tokens and drops those of devices that no longer exist. */
  async setAgentTokens(patch: Record<string, string>, keep: string[]): Promise<void> {
    const next: Record<string, string> = {};
    for (const id of keep) {
      const v = id in patch ? patch[id]! : this.agents[id];
      if (v) next[id] = v;
    }
    this.agents = next;
    await this.persist();
  }
}
