import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";
import type { MediaCapabilities, MediaCommand, MediaPayload, MediaState } from "@chrono-desk/shared";
import { z } from "zod";
import type { ConfigStore } from "./config.js";
import type { HaService } from "./ha.js";
import { HaError } from "./ha.js";
import type { HaState } from "./ha-live.js";

/** Home Assistant MediaPlayerEntityFeature bits. */
const F = { PAUSE: 1, SEEK: 2, VOLUME_SET: 4, PREVIOUS: 16, NEXT: 32, PLAY: 16384 } as const;
const COMPANION_STALE_MS = 3 * 60_000;
const MAX_ART_BYTES = 400 * 1024;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);
const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

export class MediaError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** A media_player state as a media source. Artwork is served through this server, never from HA directly. */
export function haMediaState(s: HaState): MediaState {
  const a = s.attributes ?? {};
  const features = num(a.supported_features) ?? 0;
  const has = (bit: number) => (features & bit) === bit;
  const status: MediaState["status"] =
    s.state === "playing" || s.state === "buffering" ? "playing" : s.state === "paused" ? "paused" : s.state === "off" || s.state === "unavailable" || s.state === "unknown" ? "off" : "idle";
  const picture = str(a.entity_picture);
  const updated = typeof a.media_position_updated_at === "string" ? Date.parse(a.media_position_updated_at) : NaN;
  return {
    id: `ha:${s.entity_id}`,
    provider: "home-assistant",
    source: str(a.app_name) ?? str(a.friendly_name) ?? s.entity_id,
    status,
    title: str(a.media_title),
    artist: str(a.media_artist) ?? str(a.media_album_artist),
    album: str(a.media_album_name),
    artUrl: picture ? `/api/media/art/${encodeURIComponent(`ha:${s.entity_id}`)}?v=${short(picture)}` : null,
    durationSec: num(a.media_duration),
    positionSec: num(a.media_position),
    positionAt: Number.isFinite(updated) ? updated : null,
    volume: num(a.volume_level),
    capabilities: { play: has(F.PLAY), pause: has(F.PAUSE), next: has(F.NEXT), previous: has(F.PREVIOUS), seek: has(F.SEEK), volume: has(F.VOLUME_SET) },
    updatedAt: (s.last_changed && Date.parse(s.last_changed)) || 0,
  };
}

/** What to show: something playing beats something paused; ties go to the most recent change. */
export function pickActive(sources: MediaState[]): MediaState | null {
  const rank = (m: MediaState) => (m.status === "playing" ? 2 : m.status === "paused" ? 1 : 0);
  const best = [...sources].filter((m) => rank(m) > 0 && (m.title || m.artist)).sort((a, b) => rank(b) - rank(a) || b.updatedAt - a.updatedAt)[0];
  return best ?? null;
}

const Caps = z.object({ play: z.boolean(), pause: z.boolean(), next: z.boolean(), previous: z.boolean(), seek: z.boolean(), volume: z.boolean() });
/** POST /api/media/companion/state: every active session on one phone, replacing the previous report. */
export const CompanionReport = z.object({
  sessions: z
    .array(
      z.object({
        package: z.string().regex(/^[A-Za-z0-9_.]{1,120}$/),
        app: z.string().max(60),
        status: z.enum(["playing", "paused", "idle"]),
        title: z.string().max(200).nullable(),
        artist: z.string().max(200).nullable(),
        album: z.string().max(200).nullable(),
        durationSec: z.number().min(0).nullable(),
        positionSec: z.number().min(0).nullable(),
        volume: z.number().min(0).max(1).nullable(),
        capabilities: Caps,
        /** New artwork (base64 JPEG/PNG), or omitted to keep the last one. */
        art: z.object({ mime: z.enum(["image/jpeg", "image/png"]), base64: z.string().max(Math.ceil((MAX_ART_BYTES * 4) / 3)) }).nullable().optional(),
      }),
    )
    .max(8),
});

interface CompanionEntry {
  state: MediaState;
  art: { mime: string; data: Buffer } | null;
}

/**
 * Media sources: Home Assistant media players and paired Android companions. Commands to a companion are relayed
 * over its own event stream (the phone keeps it open); commands to Home Assistant become service calls.
 */
export class MediaService {
  private readonly companion = new Map<string, CompanionEntry>();
  private readonly streams = new Map<string, Set<ServerResponse>>();

  constructor(
    private readonly config: ConfigStore,
    private readonly ha: HaService,
    private readonly onChange: () => void,
    private readonly now: () => number = Date.now,
  ) {}

  async payload(): Promise<MediaPayload> {
    const cfg = this.config.get().media;
    let haSources: MediaState[] = [];
    try {
      const states = await this.ha.statesFor(cfg.haEntities);
      haSources = cfg.haEntities.map((id) => states.get(id)).filter((s): s is HaState => !!s).map(haMediaState);
    } catch {
      /* Home Assistant down: show companions only */
    }
    const t = this.now();
    for (const [k, e] of this.companion) if (t - e.state.updatedAt > COMPANION_STALE_MS) this.companion.delete(k);
    const phones = cfg.companion ? [...this.companion.values()].map((e) => e.state) : [];
    const sources = [...phones, ...haSources];
    return { active: pickActive(sources), sources };
  }

  /** Replaces what one phone reported. */
  report(deviceId: string, deviceName: string, body: unknown): void {
    if (!this.config.get().media.companion) throw new MediaError("the Android companion is disabled in settings", 403);
    const r = CompanionReport.parse(body);
    const t = this.now();
    const prefix = `android:${deviceId}:`;
    const seen = new Set<string>();
    for (const s of r.sessions) {
      const id = prefix + s.package;
      seen.add(id);
      const prev = this.companion.get(id);
      let art = prev?.art ?? null;
      if (s.art === null) art = null;
      else if (s.art) {
        const data = Buffer.from(s.art.base64, "base64");
        if (data.length > MAX_ART_BYTES) throw new MediaError("artwork too large", 413);
        art = { mime: s.art.mime, data };
      }
      const trackChanged = prev && (prev.state.title !== s.title || prev.state.artist !== s.artist);
      if (trackChanged && s.art === undefined) art = null; // never show the previous track's cover
      this.companion.set(id, {
        art,
        state: {
          id,
          provider: "android",
          source: s.app || deviceName,
          status: s.status,
          title: s.title,
          artist: s.artist,
          album: s.album,
          artUrl: art ? `/api/media/art/${encodeURIComponent(id)}?v=${short(art.data.subarray(0, 4096).toString("base64"))}` : null,
          durationSec: s.durationSec,
          positionSec: s.positionSec,
          positionAt: s.positionSec == null ? null : t,
          volume: s.volume,
          capabilities: s.capabilities,
          updatedAt: t,
        },
      });
    }
    for (const k of [...this.companion.keys()]) if (k.startsWith(prefix) && !seen.has(k)) this.companion.delete(k);
    this.onChange();
  }

  /** Artwork bytes for a source (HA images are fetched with the server-side token). */
  async art(id: string): Promise<{ mime: string; data: Buffer } | null> {
    if (id.startsWith("android:")) return this.companion.get(id)?.art ?? null;
    if (!id.startsWith("ha:")) return null;
    const entity = id.slice(3);
    if (!this.config.get().media.haEntities.includes(entity)) return null;
    const s = (await this.ha.statesFor([entity])).get(entity);
    const pic = str(s?.attributes?.entity_picture);
    if (!pic) return null;
    return this.ha.image(pic, MAX_ART_BYTES);
  }

  /** Commands, checked against the source's reported capabilities. */
  async command(cmd: MediaCommand): Promise<void> {
    const sources = (await this.payload()).sources;
    const src = sources.find((s) => s.id === cmd.sourceId);
    if (!src) throw new MediaError("unknown media source", 404);
    const c: MediaCapabilities = src.capabilities;
    const ok =
      (cmd.action === "play" && c.play) ||
      (cmd.action === "pause" && c.pause) ||
      (cmd.action === "toggle" && (src.status === "playing" ? c.pause : c.play)) ||
      (cmd.action === "next" && c.next) ||
      (cmd.action === "previous" && c.previous) ||
      (cmd.action === "seek" && c.seek && cmd.value >= 0 && (src.durationSec == null || cmd.value <= src.durationSec)) ||
      (cmd.action === "volume" && c.volume && cmd.value >= 0 && cmd.value <= 1);
    if (!ok) throw new MediaError(`${src.source} does not support ${cmd.action} here`, 400);

    if (src.provider === "android") {
      const [, deviceId, pkg] = src.id.split(":");
      const listeners = this.streams.get(deviceId!);
      if (!listeners?.size) throw new MediaError("the phone is not connected", 409);
      const frame = `event: command\ndata: ${JSON.stringify({ package: pkg, action: cmd.action, value: "value" in cmd ? cmd.value : null })}\n\n`;
      for (const res of listeners) res.write(frame);
      return;
    }
    const entity = src.id.slice(3);
    const id = { entity_id: entity };
    const map: Record<string, [string, Record<string, unknown>]> = {
      play: ["media_play", id],
      pause: ["media_pause", id],
      toggle: ["media_play_pause", id],
      next: ["media_next_track", id],
      previous: ["media_previous_track", id],
      seek: ["media_seek", { ...id, seek_position: "value" in cmd ? cmd.value : 0 }],
      volume: ["volume_set", { ...id, volume_level: "value" in cmd ? cmd.value : 0 }],
    };
    const [service, data] = map[cmd.action]!;
    try {
      await this.ha.service("media_player", service, data);
    } catch (e) {
      throw e instanceof HaError ? new MediaError(e.message, e.status) : e;
    }
  }

  /** The command stream a companion keeps open. */
  attach(deviceId: string, res: ServerResponse): void {
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 5000\n\n");
    const set = this.streams.get(deviceId) ?? new Set();
    set.add(res);
    this.streams.set(deviceId, set);
    const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
    res.on("close", () => {
      clearInterval(ping);
      set.delete(res);
    });
  }

  closeStreams(): void {
    for (const set of this.streams.values()) for (const r of set) r.end();
    this.streams.clear();
  }
}
