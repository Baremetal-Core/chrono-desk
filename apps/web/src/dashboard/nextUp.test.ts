import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "@chrono-desk/shared";
import { upcoming } from "../core/events";
import { nextFirst } from "./widgets";

const ev = (title: string, start: string, end: string, allDay: boolean): CalendarEvent => ({ id: title, calendarId: "c", calendarName: "C", title, start, end, allDay, location: null });
const TZ = "Asia/Ho_Chi_Minh";

describe("next appointment", () => {
  it("shows an all-day appointment before a later day's timed event, and timed first within a day", () => {
    const now = Date.parse("2026-12-07T10:00:00+07:00");
    const events = [
      ev("Driver License Examination", "2026-12-19", "2026-12-20", true),
      ev("Christmas Eve", "2026-12-24", "2026-12-25", true),
      ev("Flight To Hue", "2026-12-24T15:35:00+07:00", "2026-12-24T17:05:00+07:00", false),
    ];
    expect(nextFirst(upcoming(events, now, TZ, 12), now, TZ).map((e) => e.title)).toEqual(["Driver License Examination", "Flight To Hue", "Christmas Eve"]);
  });
});
