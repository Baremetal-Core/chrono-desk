/**
 * The time in words for the typography face: "tám giờ bốn mươi tám phút sáng" / "eight forty-eight in the morning".
 * `hour` and `minute` are local; 12-hour wording with the part of the day, as people say it.
 */
export interface TimeWords {
  hour: string;
  minute: string;
  period: string;
}

const VI_DIGIT = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

/** Vietnamese number words up to 59, with the spoken forms (mốt, tư, lăm, mười). */
export function viNumber(n: number): string {
  if (n < 10) return VI_DIGIT[n]!;
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  const head = tens === 1 ? "mười" : `${VI_DIGIT[tens]} mươi`;
  if (unit === 0) return head;
  const tail = unit === 1 && tens > 1 ? "mốt" : unit === 4 && tens > 1 ? "tư" : unit === 5 ? "lăm" : VI_DIGIT[unit]!;
  return `${head} ${tail}`;
}

const EN_ONES = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty"];

export function enNumber(n: number): string {
  if (n < 20) return EN_ONES[n]!;
  const unit = n % 10;
  return unit ? `${EN_TENS[Math.floor(n / 10)]}-${EN_ONES[unit]}` : EN_TENS[Math.floor(n / 10)]!;
}

function viPeriod(h: number): string {
  if (h < 4) return "đêm";
  if (h < 11) return "sáng";
  if (h < 13) return "trưa";
  if (h < 18) return "chiều";
  if (h < 22) return "tối";
  return "đêm";
}

function enPeriod(h: number): string {
  if (h < 5 || h >= 22) return "at night";
  if (h < 12) return "in the morning";
  if (h < 18) return "in the afternoon";
  return "in the evening";
}

export function timeWords(hour: number, minute: number, lang: "vi" | "en"): TimeWords {
  const h12 = hour % 12 || 12;
  if (lang === "vi") {
    // "mười hai giờ trưa", "tám giờ đúng" for :00, otherwise "… phút".
    return { hour: `${viNumber(h12)} giờ`, minute: minute === 0 ? "đúng" : `${viNumber(minute)} phút`, period: hour === 0 ? "nửa đêm" : viPeriod(hour) };
  }
  const period = hour === 12 && minute === 0 ? "noon" : hour === 0 && minute === 0 ? "midnight" : enPeriod(hour);
  return { hour: enNumber(h12), minute: minute === 0 ? "o'clock" : minute < 10 ? `oh ${enNumber(minute)}` : enNumber(minute), period };
}
