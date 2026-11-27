import type { LunarDate } from "./lunar";

export interface Holiday {
  lunar: boolean;
  day: number;
  month: number;
  vi: string;
  en: string;
}

// Ported from chrono-node src/holidays.cpp (with English names added).
export const HOLIDAYS: readonly Holiday[] = [
  { lunar: false, day: 1, month: 1, vi: "Tết Dương lịch", en: "New Year's Day" },
  { lunar: false, day: 14, month: 2, vi: "Valentine", en: "Valentine's Day" },
  { lunar: false, day: 8, month: 3, vi: "Quốc tế Phụ nữ", en: "International Women's Day" },
  { lunar: false, day: 1, month: 5, vi: "Quốc tế Lao động", en: "International Workers' Day" },
  { lunar: false, day: 1, month: 6, vi: "Quốc tế Thiếu nhi", en: "International Children's Day" },
  { lunar: false, day: 20, month: 10, vi: "Phụ nữ Việt Nam", en: "Vietnamese Women's Day" },
  { lunar: false, day: 20, month: 11, vi: "Nhà giáo Việt Nam", en: "Vietnamese Teachers' Day" },
  { lunar: false, day: 24, month: 12, vi: "Đêm Giáng sinh", en: "Christmas Eve" },
  { lunar: false, day: 25, month: 12, vi: "Giáng sinh", en: "Christmas" },
  { lunar: true, day: 15, month: 1, vi: "Rằm tháng Giêng", en: "Lantern Festival" },
  { lunar: true, day: 10, month: 3, vi: "Giỗ Tổ Hùng Vương", en: "Hùng Kings' Commemoration" },
  { lunar: true, day: 15, month: 4, vi: "Phật Đản", en: "Buddha's Birthday" },
  { lunar: true, day: 5, month: 5, vi: "Tết Đoan Ngọ", en: "Duanwu Festival" },
  { lunar: true, day: 15, month: 7, vi: "Vu Lan", en: "Vu Lan Festival" },
  { lunar: true, day: 15, month: 8, vi: "Trung Thu", en: "Mid-Autumn Festival" },
  { lunar: true, day: 23, month: 12, vi: "Ông Công Ông Táo", en: "Kitchen Gods Day" },
];

/** Tết itself (lunar 1/1 – 1/3) is a holiday too, handled by `tetDay`. */
export function holidayOn(day: number, month: number, lunar: LunarDate): Holiday | null {
  for (const h of HOLIDAYS) {
    const hit = h.lunar
      ? !lunar.leap && lunar.day === h.day && lunar.month === h.month
      : day === h.day && month === h.month;
    if (hit) return h;
  }
  return null;
}

/** 1..3 when the date is one of the first three days of Tết, else 0. */
export function tetDay(lunar: LunarDate): number {
  return !lunar.leap && lunar.month === 1 && lunar.day <= 3 ? lunar.day : 0;
}
