// Moon phase, Meeus low-precision formulas. Port of chrono-node src/moon.cpp.
const DR = Math.PI / 180;
const sinDeg = (d: number) => Math.sin(d * DR);

export interface MoonPhase {
  lit: number; // 0..1
  angle: number; // elongation 0..360 (0 = new)
  waxing: boolean;
}

export function moonAt(utcMs: number): MoonPhase {
  const t = (utcMs / 86400000 + 2440587.5 - 2451545.0) / 36525;
  const t2 = t * t;
  const t3 = t2 * t;
  const t4 = t3 * t;
  const d = 297.8501921 + 445267.1114034 * t - 0.0018819 * t2 + t3 / 545868 - t4 / 113065000;
  const m = 357.5291092 + 35999.0502909 * t - 0.0001536 * t2 + t3 / 24490000;
  const mp = 134.9633964 + 477198.8675055 * t + 0.0087414 * t2 + t3 / 69699 - t4 / 14712000;
  const i =
    180 -
    d -
    6.289 * sinDeg(mp) +
    2.1 * sinDeg(m) -
    1.274 * sinDeg(2 * d - mp) -
    0.658 * sinDeg(2 * d) -
    0.214 * sinDeg(2 * mp) -
    0.11 * sinDeg(d);
  const angle = (((180 - i) % 360) + 360) % 360;
  return { lit: (1 + Math.cos(i * DR)) / 2, angle, waxing: angle < 180 };
}

export function moonOctant(p: MoonPhase): number {
  return Math.floor(((p.angle + 22.5) % 360) / 45);
}
