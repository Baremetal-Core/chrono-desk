import { describe, expect, it } from "vitest";
import { livePosition } from "../settings/useMedia";

describe("media position", () => {
  const m = { status: "playing" as const, positionSec: 60, positionAt: 1_000_000, durationSec: 100 };
  it("extrapolates while playing and stops at the end", () => {
    expect(livePosition(m, 1_010_000)).toBe(70);
    expect(livePosition(m, 2_000_000)).toBe(100);
  });
  it("holds while paused and reports unknown positions as null", () => {
    expect(livePosition({ ...m, status: "paused" }, 1_010_000)).toBe(60);
    expect(livePosition({ ...m, positionSec: null }, 1_010_000)).toBeNull();
  });
});
