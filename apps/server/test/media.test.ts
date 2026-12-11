import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { AuthStore } from "../src/auth.js";
import { haMediaState, pickActive } from "../src/media.js";

let dir: string;
let app: FastifyInstance | undefined;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "chrono-media-"));
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

const CSRF = { "x-chrono-desk": "1" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
async function code(role: "admin" | "control") {
  return (await new AuthStore(dir).createCode(role)).code;
}
async function browser(a: FastifyInstance, role: "admin" | "control") {
  const res = await a.inject({ method: "POST", url: "/api/auth/pair", headers: CSRF, payload: { code: await code(role), name: role } });
  return { ...CSRF, cookie: String(res.headers["set-cookie"]).split(";")[0]! };
}

const spotify = {
  entity_id: "media_player.spotify",
  state: "playing",
  last_changed: "2026-11-30T09:00:00Z",
  attributes: {
    friendly_name: "Spotify Sang",
    app_name: "Spotify",
    media_title: "Đêm Sài Gòn",
    media_artist: "Artist",
    media_album_name: "Album",
    media_duration: 240,
    media_position: 60,
    media_position_updated_at: "2026-11-30T09:01:00Z",
    volume_level: 0.4,
    entity_picture: "https://i.scdn.co/image/abc",
    supported_features: 1 | 2 | 4 | 16 | 32 | 16384,
  },
};

describe("media sources", () => {
  it("maps Home Assistant players and their capabilities", () => {
    const m = haMediaState(spotify);
    expect(m).toMatchObject({
      id: "ha:media_player.spotify",
      source: "Spotify",
      status: "playing",
      title: "Đêm Sài Gòn",
      durationSec: 240,
      positionSec: 60,
      positionAt: Date.parse("2026-11-30T09:01:00Z"),
      volume: 0.4,
      capabilities: { play: true, pause: true, next: true, previous: true, seek: true, volume: true },
    });
    expect(m.artUrl).toMatch(/^\/api\/media\/art\/ha%3Amedia_player\.spotify\?v=/);
    expect(haMediaState({ entity_id: "media_player.tv", state: "off", attributes: { supported_features: 0 } })).toMatchObject({ status: "off", artUrl: null, capabilities: { play: false, seek: false } });
  });

  it("prefers what is playing, then the latest paused source", () => {
    const s = (id: string, status: "playing" | "paused" | "idle", updatedAt: number) => ({ ...haMediaState(spotify), id, status, updatedAt });
    expect(pickActive([s("a", "paused", 5), s("b", "playing", 1), s("c", "playing", 3)])?.id).toBe("c");
    expect(pickActive([s("a", "paused", 5), s("b", "paused", 9)])?.id).toBe("b");
    expect(pickActive([s("a", "idle", 5)])).toBeNull();
  });

  it("controls Home Assistant players and proxies artwork without leaking the token", async () => {
    const calls: { url: string; auth?: string; body?: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        calls.push({ url: u, auth: (init?.headers as Record<string, string> | undefined)?.Authorization, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (u.endsWith("/api/states")) return json([spotify, { ...spotify, entity_id: "media_player.tv", state: "idle", attributes: { friendly_name: "TV", supported_features: 0, entity_picture: "/api/media_player_proxy/media_player.tv?token=x" } }]);
        if (u.startsWith("https://i.scdn.co/")) return new Response(Buffer.from([0xff, 0xd8, 0xff]), { headers: { "content-type": "image/jpeg" } });
        if (u.includes("/api/media_player_proxy/")) return new Response(Buffer.from([0x89, 0x50]), { headers: { "content-type": "image/png" } });
        return json([]);
      }),
    );
    app = await buildApp({ dataDir: dir });
    const admin = await browser(app, "admin");
    const control = await browser(app, "control");
    await app.inject({ method: "PUT", url: "/api/ha/config", headers: admin, payload: { url: "http://ha", token: "ha-secret", entities: [] } });
    const cfg = (await app.inject("/api/config")).json();
    await app.inject({ method: "PUT", url: "/api/config", headers: admin, payload: { ...cfg, media: { haEntities: ["media_player.spotify", "media_player.tv"], companion: true } } });

    const m = (await app.inject("/api/media")).json();
    expect(m.active.id).toBe("ha:media_player.spotify");
    expect(m.sources).toHaveLength(2);

    const art = await app.inject(m.active.artUrl);
    expect(art.headers["content-type"]).toBe("image/jpeg");
    expect(calls.find((c) => c.url.startsWith("https://i.scdn.co/"))?.auth).toBeUndefined();
    const tvArt = await app.inject("/api/media/art/ha%3Amedia_player.tv");
    expect(tvArt.headers["content-type"]).toBe("image/png");
    expect(calls.find((c) => c.url.includes("media_player_proxy"))?.auth).toBe("Bearer ha-secret");
    expect((await app.inject("/api/media/art/ha%3Amedia_player.other")).statusCode).toBe(404);

    const cmd = (h: Record<string, string>, payload: Record<string, unknown>) => app!.inject({ method: "POST", url: "/api/media/command", headers: h, payload });
    expect((await cmd(CSRF, { sourceId: "ha:media_player.spotify", action: "next" })).statusCode).toBe(401);
    expect((await cmd(control, { sourceId: "ha:media_player.spotify", action: "next" })).statusCode).toBe(200);
    expect(calls.at(-1)).toMatchObject({ url: "http://ha/api/services/media_player/media_next_track", body: { entity_id: "media_player.spotify" } });
    expect((await cmd(control, { sourceId: "ha:media_player.spotify", action: "seek", value: 120 })).statusCode).toBe(200);
    expect(calls.at(-1)?.body).toEqual({ entity_id: "media_player.spotify", seek_position: 120 });
    expect((await cmd(control, { sourceId: "ha:media_player.spotify", action: "seek", value: 999 })).statusCode).toBe(400);
    expect((await cmd(control, { sourceId: "ha:media_player.tv", action: "next" })).statusCode).toBe(400);
    expect((await cmd(control, { sourceId: "ha:media_player.nope", action: "play" })).statusCode).toBe(404);
  });

  it("re-pairing a companion by name replaces its entry and revokes the old token", async () => {
    app = await buildApp({ dataDir: dir });
    const admin = await browser(app, "admin");
    const pairPhone = async (name: string, client = "companion") =>
      (await app!.inject({ method: "POST", url: "/api/auth/pair", headers: CSRF, payload: { code: await code("control"), name, client } })).json() as { device: { id: string }; token: string };
    const first = await pairPhone("Note 20");
    const second = await pairPhone("Note 20");
    expect(second.device.id).toBe(first.device.id);
    const me = (token: string) => app!.inject({ url: "/api/auth/me", headers: { authorization: `Bearer ${token}` } });
    expect((await me(first.token)).json()).toEqual({ device: null });
    expect((await me(second.token)).json().device.id).toBe(first.device.id);
    // A browser display with the same name is never taken over, and a browser pairing never replaces anything.
    const display = await pairPhone("Kitchen", "browser");
    expect((await pairPhone("Kitchen", "companion")).device.id).not.toBe(display.device.id);
    expect((await app.inject({ url: "/api/auth/devices", headers: admin })).json().filter((d: { name: string }) => d.name === "Note 20")).toHaveLength(1);
  });

  it("accepts now-playing from a paired Android companion and relays commands to it", async () => {
    app = await buildApp({ dataDir: dir });
    const control = await browser(app, "control");
    const paired = await app.inject({ method: "POST", url: "/api/auth/pair", headers: CSRF, payload: { code: await code("control"), name: "Note 20", client: "companion" } });
    expect(paired.headers["set-cookie"]).toBeUndefined();
    const token = paired.json().token as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const phone = { ...CSRF, authorization: `Bearer ${token}` };

    const session = (over: Record<string, unknown> = {}) => ({
      package: "com.google.android.apps.youtube.music",
      app: "YouTube Music",
      status: "playing",
      title: "Song A",
      artist: "Band",
      album: null,
      durationSec: 200,
      positionSec: 10,
      volume: null,
      capabilities: { play: true, pause: true, next: true, previous: true, seek: false, volume: false },
      art: { mime: "image/jpeg", base64: Buffer.from([0xff, 0xd8, 1, 2]).toString("base64") },
      ...over,
    });
    expect((await app.inject({ method: "POST", url: "/api/media/companion/state", headers: CSRF, payload: { sessions: [session()] } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/media/companion/state", headers: phone, payload: { sessions: [session()] } })).statusCode).toBe(200);
    let m = (await app.inject("/api/media")).json();
    const id = `android:${paired.json().device.id}:com.google.android.apps.youtube.music`;
    expect(m.active).toMatchObject({ id, provider: "android", source: "YouTube Music", title: "Song A", positionSec: 10 });
    expect((await app.inject(m.active.artUrl)).headers["content-type"]).toBe("image/jpeg");

    // A new track without new artwork must not keep the old cover.
    await app.inject({ method: "POST", url: "/api/media/companion/state", headers: phone, payload: { sessions: [session({ title: "Song B", art: undefined })] } });
    m = (await app.inject("/api/media")).json();
    expect(m.active).toMatchObject({ title: "Song B", artUrl: null });

    // Commands need the phone to be connected; they arrive on its stream.
    expect((await app.inject({ method: "POST", url: "/api/media/command", headers: control, payload: { sourceId: id, action: "next" } })).statusCode).toBe(409);
    await app.listen({ port: 0, host: "127.0.0.1" });
    const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const ctrl = new AbortController();
    const stream = await fetch(`${base}/api/media/companion/commands`, { headers: { authorization: `Bearer ${token}` }, signal: ctrl.signal });
    const reader = stream.body!.getReader();
    expect((await app.inject({ method: "POST", url: "/api/media/command", headers: control, payload: { sourceId: id, action: "next" } })).statusCode).toBe(200);
    let text = "";
    while (!text.includes("event: command")) text += new TextDecoder().decode((await reader.read()).value);
    expect(text).toContain('"package":"com.google.android.apps.youtube.music","action":"next"');
    expect((await app.inject({ method: "POST", url: "/api/media/command", headers: control, payload: { sourceId: id, action: "seek", value: 5 } })).statusCode).toBe(400);
    ctrl.abort();

    // An empty report clears the phone's sessions.
    await app.inject({ method: "POST", url: "/api/media/companion/state", headers: phone, payload: { sessions: [] } });
    expect((await app.inject("/api/media")).json()).toEqual({ active: null, sources: [] });
    expect((await app.inject({ method: "POST", url: "/api/media/companion/state", headers: phone, payload: { sessions: [session({ package: "bad name!" })] } })).statusCode).toBe(400);
  });
});
