import { PHRASES_VI } from "./data/phrases";

/** The proverb of the day (by local date, YYYY-MM-DD): the same all day, a different one each day. */
export function proverbOf(ymd: string): { text: string; author: string } {
  const days = Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);
  const n = PHRASES_VI.length;
  return { text: PHRASES_VI[((days % n) + n) % n]!, author: "Ca dao tục ngữ" };
}
