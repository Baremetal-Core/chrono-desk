import { describe, expect, it } from "vitest";
import { autoMode, type ModeInput } from "./modes";

const base: ModeInput = { view: "dashboard", idleSec: 0, returnAfterSec: 30, ambientAfterSec: 0, mediaModeOnPlay: false, prevMedia: null, media: null };
const playing = { id: "a", status: "playing" as const };

describe("automatic display modes", () => {
  it("opens Media mode only when playback starts, if enabled", () => {
    expect(autoMode({ ...base, media: playing })).toBeNull();
    expect(autoMode({ ...base, mediaModeOnPlay: true, media: playing })).toBe("media");
    expect(autoMode({ ...base, mediaModeOnPlay: true, view: "clock", prevMedia: { id: "a", status: "paused" }, media: playing })).toBe("media");
    // Already playing (or first load) is not a start; other apps are not interrupted.
    expect(autoMode({ ...base, mediaModeOnPlay: true, prevMedia: playing, media: playing })).toBeNull();
    expect(autoMode({ ...base, mediaModeOnPlay: true, prevMedia: undefined, media: playing })).toBeNull();
    expect(autoMode({ ...base, mediaModeOnPlay: true, view: "settings", media: playing })).toBeNull();
    expect(autoMode({ ...base, mediaModeOnPlay: true, media: { id: "b", status: "paused" } })).toBeNull();
  });

  it("returns idle apps to the dashboard, except Media mode while playing", () => {
    expect(autoMode({ ...base, view: "weather", idleSec: 31 })).toBe("dashboard");
    expect(autoMode({ ...base, view: "weather", idleSec: 31, returnAfterSec: 0 })).toBeNull();
    expect(autoMode({ ...base, view: "media", idleSec: 31, media: playing, prevMedia: playing })).toBeNull();
    expect(autoMode({ ...base, view: "media", idleSec: 31, media: { id: "a", status: "paused" } })).toBe("dashboard");
    expect(autoMode({ ...base, view: "clock", idleSec: 999 })).toBeNull();
  });

  it("moves an idle dashboard to the ambient clock when enabled", () => {
    expect(autoMode({ ...base, idleSec: 999 })).toBeNull();
    expect(autoMode({ ...base, idleSec: 121, ambientAfterSec: 120 })).toBe("clock");
    expect(autoMode({ ...base, idleSec: 60, ambientAfterSec: 120 })).toBeNull();
  });
});
