// Vietnamese lunar calendar (UTC+7). Port of chrono-node src/lunar.cpp.
// Table-driven for 1900–2100 (exact astronomy), Meeus formula outside it.
import { LUNAR_TABLE, TABLE_FIRST_YEAR, TABLE_LAST_YEAR } from "./data/lunar-table";

export interface LunarDate {
  day: number;
  month: number;
  year: number; // lunar year
  leap: boolean;
}

const TZ = 7;
const DR = Math.PI / 180;
const SYNODIC = 29.530588853;
const NEW_MOON_1900 = 2415021.076998695;

export function julianDay(d: number, m: number, y: number): number {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return (
    d +
    Math.floor((153 * mm + 2) / 5) +
    365 * yy +
    Math.floor(yy / 4) -
    Math.floor(yy / 100) +
    Math.floor(yy / 400) -
    32045
  );
}

function newMoonDay(k: number): number {
  const t = k / 1236.85;
  const t2 = t * t;
  const t3 = t2 * t;
  let jd = 2415020.75933 + 29.53058868 * k + 0.0001178 * t2 - 0.000000155 * t3;
  jd += 0.00033 * Math.sin((166.56 + 132.87 * t - 0.009173 * t2) * DR);
  const m = 359.2242 + 29.10535608 * k - 0.0000333 * t2 - 0.00000347 * t3;
  const mp = 306.0253 + 385.81691806 * k + 0.0107306 * t2 + 0.00001236 * t3;
  const f = 21.2964 + 390.67050646 * k - 0.0016528 * t2 - 0.00000239 * t3;
  let c = (0.1734 - 0.000393 * t) * Math.sin(m * DR) + 0.0021 * Math.sin(2 * DR * m);
  c += -0.4068 * Math.sin(mp * DR) + 0.0161 * Math.sin(DR * 2 * mp) - 0.0004 * Math.sin(DR * 3 * mp);
  c += 0.0104 * Math.sin(DR * 2 * f) - 0.0051 * Math.sin(DR * (m + mp)) - 0.0074 * Math.sin(DR * (m - mp));
  c += 0.0004 * Math.sin(DR * (2 * f + m)) - 0.0004 * Math.sin(DR * (2 * f - m));
  c += -0.0006 * Math.sin(DR * (2 * f + mp)) + 0.001 * Math.sin(DR * (2 * f - mp));
  c += 0.0005 * Math.sin(DR * (2 * mp + m));
  const deltaT =
    t < -11
      ? 0.001 + 0.000839 * t + 0.0002261 * t2 - 0.00000845 * t3 - 0.000000081 * t * t3
      : -0.000278 + 0.000265 * t + 0.000262 * t2;
  return Math.floor(jd + c - deltaT + 0.5 + TZ / 24);
}

function solarTerm(day: number): number {
  const t = (day - 0.5 - TZ / 24 - 2451545.0) / 36525;
  const t2 = t * t;
  const m = 357.5291 + 35999.0503 * t - 0.0001559 * t2 - 0.00000048 * t * t2;
  const l0 = 280.46645 + 36000.76983 * t + 0.0003032 * t2;
  const dl =
    (1.9146 - 0.004817 * t - 0.000014 * t2) * Math.sin(DR * m) +
    (0.019993 - 0.000101 * t) * Math.sin(DR * 2 * m) +
    0.00029 * Math.sin(DR * 3 * m);
  let l = (l0 + dl) * DR;
  l -= 2 * Math.PI * Math.floor(l / (2 * Math.PI));
  return Math.floor((l / Math.PI) * 6);
}

function month11(year: number): number {
  const k = Math.floor((julianDay(31, 12, year) - 2415021) / SYNODIC);
  const nm = newMoonDay(k);
  return solarTerm(nm) >= 9 ? newMoonDay(k - 1) : nm;
}

function leapMonthOffset(a11: number): number {
  const k = Math.floor((a11 - NEW_MOON_1900) / SYNODIC + 0.5);
  let i = 1;
  let arc = solarTerm(newMoonDay(k + i));
  let last: number;
  do {
    last = arc;
    i++;
    arc = solarTerm(newMoonDay(k + i));
  } while (arc !== last && i < 14);
  return i - 1;
}

function toDayNumber(d: number, m: number, y: number): number {
  let a11: number;
  let b11: number;
  if (m < 11) {
    a11 = month11(y - 1);
    b11 = month11(y);
  } else {
    a11 = month11(y);
    b11 = month11(y + 1);
  }
  const k = Math.floor(0.5 + (a11 - NEW_MOON_1900) / SYNODIC);
  let off = m - 11;
  if (off < 0) off += 12;
  if (b11 - a11 > 365 && off >= leapMonthOffset(a11)) off++;
  return newMoonDay(k + off) + d - 1;
}

const inTable = (y: number) => y >= TABLE_FIRST_YEAR && y <= TABLE_LAST_YEAR;
const entry = (y: number) => LUNAR_TABLE[y - TABLE_FIRST_YEAR] as number;
const tetDay = (y: number) => julianDay(1, 1, y) + ((entry(y) >> 17) & 0x3f);

function fromTable(dayNumber: number, year: number): LunarDate | null {
  let ly = year;
  if (!inTable(ly) || dayNumber < tetDay(ly)) ly--;
  if (!inTable(ly) || dayNumber < tetDay(ly)) return null;
  const e = entry(ly);
  const leapMonth = (e >> 13) & 0xf;
  let start = tetDay(ly);
  let month = 1;
  let leap = false;
  for (let i = 0; i < (leapMonth ? 13 : 12); i++) {
    const length = (e >> i) & 1 ? 30 : 29;
    if (dayNumber < start + length) {
      return { day: dayNumber - start + 1, month, year: ly, leap };
    }
    start += length;
    if (!leap && month === leapMonth) {
      leap = true;
    } else {
      leap = false;
      month++;
    }
  }
  return null;
}

function fromSolarFormula(dayNumber: number, year: number): LunarDate {
  const k = Math.floor((dayNumber - NEW_MOON_1900) / SYNODIC);
  let monthStart = newMoonDay(k + 1);
  if (monthStart > dayNumber) monthStart = newMoonDay(k);
  let a11 = month11(year);
  let b11 = a11;
  let lunarYear: number;
  if (a11 >= monthStart) {
    lunarYear = year;
    a11 = month11(year - 1);
  } else {
    lunarYear = year + 1;
    b11 = month11(year + 1);
  }
  const day = dayNumber - monthStart + 1;
  const diff = Math.floor((monthStart - a11) / 29);
  let month = diff + 11;
  let leap = false;
  if (b11 - a11 > 365) {
    const leapDiff = leapMonthOffset(a11);
    if (diff >= leapDiff) {
      month = diff + 10;
      leap = diff === leapDiff;
    }
  }
  if (month > 12) month -= 12;
  if (month >= 11 && diff < 4) lunarYear -= 1;
  return { day, month, year: lunarYear, leap };
}

export function fromSolar(day: number, month: number, year: number): LunarDate {
  const dn = julianDay(day, month, year);
  return fromTable(dn, year) ?? fromSolarFormula(dn, year);
}

/** Days until the next Tết; 0 on Tết itself. */
export function daysToTet(day: number, month: number, year: number): number {
  const l = fromSolar(day, month, year);
  if (l.month === 1 && l.day === 1 && !l.leap) return 0;
  const today = julianDay(day, month, year);
  const next = inTable(l.year + 1) ? tetDay(l.year + 1) : toDayNumber(1, 1, l.year + 1);
  return next - today;
}

const STEMS = ["Giáp", "Ất", "Bính", "Đinh", "Mậu", "Kỷ", "Canh", "Tân", "Nhâm", "Quý"];
const BRANCHES = ["Tý", "Sửu", "Dần", "Mão", "Thìn", "Tỵ", "Ngọ", "Mùi", "Thân", "Dậu", "Tuất", "Hợi"];

/** Can chi name of a lunar year, e.g. 2026 → "Bính Ngọ". */
export function yearName(lunarYear: number): string {
  return `${STEMS[(lunarYear + 6) % 10]} ${BRANCHES[(lunarYear + 8) % 12]}`;
}
