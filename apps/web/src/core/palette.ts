// Time-of-day colour palettes, ported from chrono-node src/ui_theme.cpp.
// Blending happens in HSV along the shorter hue arc so transitions stay saturated.
export type Rgb = [number, number, number];
export interface Palette {
  top: string;
  bottom: string;
}

const NIGHT: [Rgb, Rgb] = [[255, 70, 150], [220, 0, 200]];
const SUNRISE: [Rgb, Rgb] = [[255, 200, 0], [255, 40, 80]];
const DAY: [Rgb, Rgb] = [[255, 225, 0], [255, 90, 0]];
const SUNSET: [Rgb, Rgb] = [[255, 120, 0], [235, 0, 130]];
const EVENING: [Rgb, Rgb] = [[0, 220, 255], [40, 90, 255]];

const STOPS: { minute: number; colors: [Rgb, Rgb] }[] = [
  { minute: 0, colors: NIGHT },
  { minute: 5 * 60, colors: NIGHT },
  { minute: 6 * 60 + 30, colors: SUNRISE },
  { minute: 9 * 60, colors: DAY },
  { minute: 16 * 60, colors: DAY },
  { minute: 18 * 60 + 30, colors: SUNSET },
  { minute: 20 * 60, colors: EVENING },
  { minute: 21 * 60 + 15, colors: EVENING },
  { minute: 22 * 60, colors: NIGHT },
  { minute: 24 * 60, colors: NIGHT },
];

type Hsv = [number, number, number];

function toHsv([r8, g8, b8]: Rgb): Hsv {
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (mx === r) h = 60 * (((g - b) / d + 6) % 6);
    else if (mx === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  return [h, mx > 0 ? d / mx : 0, mx];
}

function fromHsv([h, s, v]: Hsv): Rgb {
  const k = [5, 3, 1];
  return k.map((n) => {
    const t = (n + h / 60) % 6;
    const f = v - v * s * Math.max(0, Math.min(t, 4 - t, 1));
    return Math.round(f * 255);
  }) as Rgb;
}

export function blendHsv(a: Rgb, b: Rgb, t: number): Rgb {
  const x = toHsv(a);
  const y = toHsv(b);
  let dh = y[0] - x[0];
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const h = (((x[0] + dh * t) % 360) + 360) % 360;
  return fromHsv([h, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

export const rgbCss = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;

const toPalette = (top: Rgb, bottom: Rgb): Palette => ({ top: rgbCss(top), bottom: rgbCss(bottom) });

export function paletteForMinute(minuteOfDay: number): Palette {
  const m = Math.max(0, Math.min(24 * 60 - 1, minuteOfDay));
  for (let i = 1; i < STOPS.length; i++) {
    const a = STOPS[i - 1]!;
    const b = STOPS[i]!;
    if (m <= b.minute) {
      const t = (m - a.minute) / (b.minute - a.minute);
      return toPalette(blendHsv(a.colors[0], b.colors[0], t), blendHsv(a.colors[1], b.colors[1], t));
    }
  }
  return toPalette(...NIGHT);
}

export const nightPalette = (): Palette => toPalette(...NIGHT);

export type ColorStyleKey =
  | "time"
  | "mix"
  | "sunset"
  | "ocean"
  | "aurora"
  | "neon"
  | "fire"
  | "candy";

export const COLOR_STYLES: Record<Exclude<ColorStyleKey, "time" | "mix">, Palette> = {
  sunset: toPalette([255, 176, 0], [255, 45, 111]),
  ocean: toPalette([0, 229, 255], [41, 98, 255]),
  aurora: toPalette([61, 255, 138], [138, 92, 255]),
  neon: toPalette([0, 255, 240], [255, 0, 200]),
  fire: toPalette([255, 224, 0], [255, 42, 0]),
  candy: toPalette([255, 138, 216], [155, 92, 255]),
};

/** Styles that "mix" takes turns through. */
export const MIX_STYLES: Exclude<ColorStyleKey, "mix">[] = ["time", ...(Object.keys(COLOR_STYLES) as Exclude<ColorStyleKey, "time" | "mix">[])];
export const COLOR_STYLE_KEYS: ColorStyleKey[] = [...MIX_STYLES, "mix"];

/** Deterministic rotation: every `everyMin` minutes the next item, identical on all displays (no timers or state). */
export const mixIndex = (epochMinutes: number, everyMin: number, count: number) => Math.floor(epochMinutes / Math.max(1, everyMin)) % Math.max(1, count);

/** Day-cycle palette, or a fixed preset; night mode always wins. */
export function resolvePalette(style: Exclude<ColorStyleKey, "mix">, minuteOfDay: number, night: boolean): Palette {
  if (night) return nightPalette();
  return style === "time" ? paletteForMinute(minuteOfDay) : COLOR_STYLES[style];
}
