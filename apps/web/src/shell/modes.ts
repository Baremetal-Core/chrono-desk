import type { MediaState } from "@chrono-desk/shared";

export type ModeView = "dashboard" | "launcher" | string;

export interface ModeInput {
  view: ModeView;
  /** Seconds since the last touch/key. */
  idleSec: number;
  /** Apps go back to the dashboard after this much inactivity; 0 = never. */
  returnAfterSec: number;
  /** Dashboard goes to the ambient clock after this much inactivity; 0 = never. */
  ambientAfterSec: number;
  mediaModeOnPlay: boolean;
  /** Media before and after the latest update (undefined = not known yet, e.g. first load). */
  prevMedia: Pick<MediaState, "id" | "status"> | null | undefined;
  media: Pick<MediaState, "id" | "status"> | null | undefined;
}

/**
 * Where the display should go on its own, or null to stay. All transitions are opt-in settings:
 *  - something starts playing (a new source or play after pause) on the dashboard/clock → Media mode
 *  - an app left alone → dashboard (but not Media mode while it is playing, nor the ambient clock)
 *  - the dashboard left alone → ambient clock
 */
export function autoMode(i: ModeInput): "media" | "dashboard" | "clock" | null {
  const playing = i.media?.status === "playing";
  const started = playing && i.prevMedia !== undefined && (i.prevMedia?.id !== i.media!.id || i.prevMedia?.status !== "playing");
  if (i.mediaModeOnPlay && started && (i.view === "dashboard" || i.view === "clock")) return "media";
  if (i.view !== "dashboard" && i.view !== "clock" && i.returnAfterSec > 0 && i.idleSec > i.returnAfterSec && !(i.view === "media" && playing)) return "dashboard";
  if (i.view === "dashboard" && i.ambientAfterSec > 0 && i.idleSec > i.ambientAfterSec) return "clock";
  return null;
}
