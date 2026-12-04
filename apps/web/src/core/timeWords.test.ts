import { describe, expect, it } from "vitest";
import { enNumber, timeWords, viNumber } from "./timeWords";

describe("time in words", () => {
  it("speaks Vietnamese numbers the way people say them", () => {
    expect([1, 5, 10, 11, 14, 15, 20, 21, 24, 25, 31, 48, 55, 59].map(viNumber)).toEqual([
      "một",
      "năm",
      "mười",
      "mười một",
      "mười bốn",
      "mười lăm",
      "hai mươi",
      "hai mươi mốt",
      "hai mươi tư",
      "hai mươi lăm",
      "ba mươi mốt",
      "bốn mươi tám",
      "năm mươi lăm",
      "năm mươi chín",
    ]);
  });
  it("reads a Vietnamese time with the part of the day", () => {
    expect(timeWords(8, 48, "vi")).toEqual({ hour: "tám giờ", minute: "bốn mươi tám phút", period: "sáng" });
    expect(timeWords(12, 0, "vi")).toEqual({ hour: "mười hai giờ", minute: "đúng", period: "trưa" });
    expect(timeWords(19, 5, "vi")).toEqual({ hour: "bảy giờ", minute: "năm phút", period: "tối" });
    expect(timeWords(0, 30, "vi").period).toBe("nửa đêm");
  });
  it("reads an English time", () => {
    expect(enNumber(48)).toBe("forty-eight");
    expect(timeWords(8, 48, "en")).toEqual({ hour: "eight", minute: "forty-eight", period: "in the morning" });
    expect(timeWords(15, 5, "en")).toEqual({ hour: "three", minute: "oh five", period: "in the afternoon" });
    expect(timeWords(12, 0, "en")).toEqual({ hour: "twelve", minute: "o'clock", period: "noon" });
    expect(timeWords(23, 30, "en").period).toBe("at night");
  });
});

import { sceneFor } from "../faces/scenic/Scenic";

describe("scenic face", () => {
  it("auto picks sky by day, synthwave in the evening and aurora at night", () => {
    expect([5, 6, 17, 18, 21, 22].map((h) => sceneFor("auto", h))).toEqual(["aurora", "sky", "sky", "synthwave", "synthwave", "aurora"]);
    expect(sceneFor("synthwave", 9)).toBe("synthwave");
  });
});
