import { describe, expect, it } from "vitest";
import type { HaEntity } from "@chrono-desk/shared";
import { CONFIRM_TIMEOUT_MS, NOTICE_MS, commandState, entitySignature } from "./haCommand";

const light = (p: Partial<HaEntity> = {}): HaEntity => ({ id: "light.a", name: "A", domain: "light", state: "off", ...p });

describe("Home Assistant command state", () => {
  const sent = { from: entitySignature(light()), sentAt: 1000 };

  it("is pending until Home Assistant reports a change, then done", () => {
    expect(commandState(sent, light(), 1500)).toEqual({ kind: "pending" });
    expect(commandState(sent, light({ state: "on" }), 1500)).toEqual({ kind: "idle" });
    // A brightness or target change also counts as confirmation.
    expect(commandState(sent, light({ brightness: 40 }), 1500)).toEqual({ kind: "idle" });
  });

  it("says 'not confirmed' when nothing changed in time, then clears", () => {
    expect(commandState(sent, light(), 1000 + CONFIRM_TIMEOUT_MS + 1)).toEqual({ kind: "unconfirmed" });
    expect(commandState(sent, light(), 1000 + CONFIRM_TIMEOUT_MS + NOTICE_MS + 1)).toEqual({ kind: "idle" });
  });

  it("shows a refusal even if the state did not change", () => {
    expect(commandState({ ...sent, error: "HTTP 502" }, light(), 1200)).toEqual({ kind: "failed", error: "HTTP 502" });
    expect(commandState(undefined, light(), 1200)).toEqual({ kind: "idle" });
  });
});
