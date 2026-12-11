import { createHash, randomBytes, randomInt } from "node:crypto";
import path from "node:path";
import type { PairedDevice, PairingCode, Role } from "@chrono-desk/shared";
import { readJson, writeAtomic } from "./config.js";

/**
 * Paired displays and one-time pairing codes.
 *
 * - A device credential is 32 random bytes (base64url) kept by the browser in an httpOnly cookie; only its SHA-256
 *   is stored, in `devices.json` (0600).
 * - Pairing codes are 8 digits, single use, valid 10 minutes, stored hashed in `pairing-codes.json` (0600). The
 *   `pair-code` CLI writes that file directly, so access to the server's data directory is what authorizes the
 *   first admin; admins can then create codes from the UI.
 * - Failed pairing attempts are rate limited.
 */

export const CODE_TTL_MS = 10 * 60_000;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 10 * 60_000;
const TOUCH_EVERY_MS = 10 * 60_000;
const MAX_DEVICES = 50;

interface DeviceRecord extends PairedDevice {
  tokenHash: string;
  /** How it paired; records from before this field are treated as possibly a companion. */
  client?: "browser" | "companion";
}
interface CodeRecord {
  codeHash: string;
  role: Role;
  expiresAt: number;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const publicView = ({ tokenHash: _t, client: _c, ...d }: DeviceRecord): PairedDevice => d;
export const roleAllows = (have: Role, need: Role) => have === "admin" || need === "control";

export class PairingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export class AuthStore {
  private devices: DeviceRecord[] = [];
  private byHash = new Map<string, DeviceRecord>();
  private failures: number[] = [];
  private writing: Promise<void> = Promise.resolve();
  /** Pairing and code creation run one at a time: the rate limit and single use must hold under concurrency. */
  private lock: Promise<unknown> = Promise.resolve();
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => undefined);
    return run;
  }

  constructor(
    private readonly dataDir: string,
    private readonly now: () => number = Date.now,
  ) {}

  private get devicesFile() {
    return path.join(this.dataDir, "devices.json");
  }
  private get codesFile() {
    return path.join(this.dataDir, "pairing-codes.json");
  }

  async load(): Promise<void> {
    const raw = (await readJson(this.devicesFile)) as { devices?: DeviceRecord[] } | undefined;
    this.devices = Array.isArray(raw?.devices) ? raw.devices.filter((d) => d && typeof d.tokenHash === "string" && (d.role === "admin" || d.role === "control")) : [];
    this.reindex();
  }

  private reindex() {
    this.byHash = new Map(this.devices.map((d) => [d.tokenHash, d]));
  }

  private persist(): Promise<void> {
    const data = JSON.stringify({ devices: this.devices }, null, 2) + "\n";
    const write = this.writing.then(() => writeAtomic(this.devicesFile, data, 0o600));
    this.writing = write.catch(() => undefined);
    return write;
  }

  private async readCodes(): Promise<CodeRecord[]> {
    const raw = (await readJson(this.codesFile)) as { codes?: CodeRecord[] } | undefined;
    return (Array.isArray(raw?.codes) ? raw.codes : []).filter((c) => c && c.expiresAt > this.now());
  }

  private writeCodes(codes: CodeRecord[]): Promise<void> {
    return writeAtomic(this.codesFile, JSON.stringify({ codes }) + "\n", 0o600);
  }

  /** New one-time code. The plain code is returned once and never stored. */
  createCode(role: Role, ttlMs = CODE_TTL_MS): Promise<PairingCode> {
    return this.serial(() => this.createCodeNow(role, ttlMs));
  }

  private async createCodeNow(role: Role, ttlMs: number): Promise<PairingCode> {
    const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
    const expiresAt = this.now() + ttlMs;
    const codes = await this.readCodes();
    codes.push({ codeHash: sha256(code), role, expiresAt });
    await this.writeCodes(codes.slice(-20));
    return { code, role, expiresAt };
  }

  /** Exchanges a code for a device credential. Throws PairingError (401 wrong/expired, 429 too many attempts). */
  pair(code: string, name: string, client: "browser" | "companion" = "browser"): Promise<{ device: PairedDevice; token: string }> {
    return this.serial(() => this.pairNow(code, name, client));
  }

  private async pairNow(code: string, name: string, client: "browser" | "companion"): Promise<{ device: PairedDevice; token: string }> {
    const t = this.now();
    this.failures = this.failures.filter((f) => t - f < FAILURE_WINDOW_MS);
    if (this.failures.length >= MAX_FAILURES) throw new PairingError("too many attempts, try again in a few minutes", 429);
    const codes = await this.readCodes();
    const hash = sha256(code.replace(/\s+/g, ""));
    const hit = codes.find((c) => c.codeHash === hash);
    if (!hit) {
      this.failures.push(t);
      throw new PairingError("wrong or expired code", 401);
    }
    await this.writeCodes(codes.filter((c) => c !== hit));
    const token = randomBytes(32).toString("base64url");
    const label = name.trim().slice(0, 40) || "Display";
    // Re-pairing a reinstalled companion (its credential is lost with the app) takes over the existing entry
    // instead of leaving a dead duplicate; the old token stops working.
    const existing = client === "companion" ? this.devices.find((d) => d.name === label && d.client !== "browser" && d.role !== "admin") : undefined;
    if (existing) {
      existing.tokenHash = sha256(token);
      existing.role = hit.role;
      existing.client = "companion";
      existing.lastSeen = t;
      this.reindex();
      await this.persist();
      return { device: publicView(existing), token };
    }
    if (this.devices.length >= MAX_DEVICES) throw new PairingError("too many paired devices; revoke one first", 409);
    const rec: DeviceRecord = {
      id: randomBytes(6).toString("hex"),
      name: label,
      role: hit.role,
      createdAt: t,
      lastSeen: t,
      tokenHash: sha256(token),
      client,
    };
    this.devices.push(rec);
    this.reindex();
    await this.persist();
    return { device: publicView(rec), token };
  }

  /** The device a credential belongs to (and refreshes its last-seen time, persisted occasionally). */
  authenticate(token: string | undefined): PairedDevice | null {
    if (!token || token.length > 100) return null;
    const rec = this.byHash.get(sha256(token));
    if (!rec) return null;
    const t = this.now();
    if (t - rec.lastSeen > TOUCH_EVERY_MS) {
      rec.lastSeen = t;
      void this.persist().catch(() => undefined);
    }
    return publicView(rec);
  }

  list(): PairedDevice[] {
    return this.devices.map(publicView).sort((a, b) => b.lastSeen - a.lastSeen);
  }

  private admins = () => this.devices.filter((d) => d.role === "admin").length;

  async update(id: string, patch: { name?: string; role?: Role }): Promise<PairedDevice> {
    const rec = this.devices.find((d) => d.id === id);
    if (!rec) throw new PairingError("no such device", 404);
    if (patch.role && patch.role !== "admin" && rec.role === "admin" && this.admins() === 1) {
      throw new PairingError("cannot demote the last admin", 409);
    }
    if (patch.name !== undefined) rec.name = patch.name.trim().slice(0, 40) || rec.name;
    if (patch.role) rec.role = patch.role;
    await this.persist();
    return publicView(rec);
  }

  /** Revokes a device. The last admin can only remove itself (recover with the pair-code CLI). */
  async revoke(id: string, by: PairedDevice | null): Promise<void> {
    const rec = this.devices.find((d) => d.id === id);
    if (!rec) throw new PairingError("no such device", 404);
    if (rec.role === "admin" && this.admins() === 1 && by?.id !== id) throw new PairingError("cannot revoke the last admin", 409);
    this.devices = this.devices.filter((d) => d !== rec);
    this.reindex();
    await this.persist();
  }
}
