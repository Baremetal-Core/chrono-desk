import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "@chrono-desk/shared";
import { eventDays, eventsByDay, midnightIn, nextHoliday, upcoming, whenOf, ymdKey } from "./events";

const ev = (p: Partial<CalendarEvent>): CalendarEvent => ({
  id: p.title ?? "e",
  calendarId: "calendar.a",
  calendarName: "A",
  title: "e",
  allDay: false,
  start: "",
  end: "",
  location: null,
  ...p,
});
const VN = "Asia/Ho_Chi_Minh";
const days = (e: CalendarEvent, tz = VN) => eventDays(e, tz).map(ymdKey);

describe("calendar events", () => {
  it("finds local midnight, including on a DST change day", () => {
    expect(midnightIn({ year: 2026, month: 12, day: 1 }, VN)).toBe(Date.UTC(2026, 10, 30, 17));
    expect(midnightIn({ year: 2026, month: 3, day: 8 }, "America/New_York")).toBe(Date.UTC(2026, 2, 8, 5));
    expect(midnightIn({ year: 2026, month: 3, day: 9 }, "America/New_York")).toBe(Date.UTC(2026, 2, 9, 4));
  });

  it("buckets all-day (end exclusive) and timed events into local days", () => {
    expect(days(ev({ allDay: true, start: "2026-12-01", end: "2026-12-03" }))).toEqual(["2026-12-01", "2026-12-02"]);
    expect(days(ev({ allDay: true, start: "2026-12-01", end: "2026-12-01" }))).toEqual(["2026-12-01"]);
    expect(days(ev({ start: "2026-12-01T23:00:00+07:00", end: "2026-12-02T01:00:00+07:00" }))).toEqual(["2026-12-01", "2026-12-02"]);
    expect(days(ev({ start: "2026-12-01T22:00:00+07:00", end: "2026-12-02T00:00:00+07:00" }))).toEqual(["2026-12-01"]);
    // The same instant is a different day for a display in another zone.
    expect(days(ev({ start: "2026-12-01T20:00:00Z", end: "2026-12-01T21:00:00Z" }))).toEqual(["2026-12-02"]);
    expect(eventsByDay([ev({ title: "a", allDay: true, start: "2026-12-01", end: "2026-12-02" })], VN).get("2026-12-01")?.[0]?.title).toBe("a");
  });

  it("keeps events that have not ended and orders them", () => {
    const now = Date.parse("2026-12-01T10:00:00+07:00");
    const list = [
      ev({ title: "later", start: "2026-12-03T09:00:00+07:00", end: "2026-12-03T10:00:00+07:00" }),
      ev({ title: "done", start: "2026-12-01T08:00:00+07:00", end: "2026-12-01T09:00:00+07:00" }),
      ev({ title: "today all day", allDay: true, start: "2026-12-01", end: "2026-12-02" }),
      ev({ title: "soon", start: "2026-12-01T14:00:00+07:00", end: "2026-12-01T15:00:00+07:00" }),
    ];
    expect(upcoming(list, now, VN).map((e) => e.title)).toEqual(["today all day", "soon", "later"]);
    expect(whenOf(list[2]!, now, VN)).toEqual({ kind: "now", until: null });
    expect(whenOf(list[0]!, now, VN)).toMatchObject({ kind: "day", offset: 2, time: Date.parse("2026-12-03T09:00:00+07:00") });
  });

  it("finds the next holiday, including Tết", () => {
    expect(nextHoliday({ year: 2026, month: 11, day: 30 })).toMatchObject({ date: { year: 2026, month: 12, day: 24 }, inDays: 24 });
    expect(nextHoliday({ year: 2027, month: 1, day: 31 })).toEqual({ date: { year: 2027, month: 2, day: 6 }, inDays: 6, holiday: null });
  });
});
