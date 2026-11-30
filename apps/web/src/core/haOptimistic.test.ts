import { describe, expect, it } from "vitest";
import type { HaEntity } from "@chrono-desk/shared";
import { actionFor, applyIntents, confirmed, intentFor, mergeIntent, needsSend } from "./haOptimistic";

const lamp = (state: string, brightness: number | null = null): HaEntity => ({ id: "light.desk", name: "Desk", domain: "light", state, brightness, dimmable: true });

describe("optimistic Home Assistant control", () => {
  it("shows the wish at once and sends an explicit value, never a toggle", () => {
    const it1 = intentFor(lamp("off"), { entityId: "light.desk", action: "toggle" }, 0)!;
    expect(applyIntents(lamp("off"), [it1]).state).toBe("on");
    expect(actionFor(it1)).toEqual({ entityId: "light.desk", action: "turn_on" });
  });

  it("a quick double tap before anything is sent needs no command", () => {
    const first = intentFor(lamp("off"), { entityId: "light.desk", action: "toggle" }, 0)!;
    const shown = applyIntents(lamp("off"), [first]);
    const second = mergeIntent(first, intentFor(shown, { entityId: "light.desk", action: "toggle" }, 100)!);
    expect(second.patch.state).toBe("off");
    expect(needsSend(second, lamp("off"))).toBe(false);
  });

  it("a tap while the first command is in flight is sent even though HA still reports the old state", () => {
    const sent = { ...intentFor(lamp("off"), { entityId: "light.desk", action: "toggle" }, 0)!, sent: { state: "on" } };
    const back = mergeIntent(sent, intentFor(lamp("on"), { entityId: "light.desk", action: "toggle" }, 300)!);
    expect(back.patch.state).toBe("off");
    expect(needsSend(back, lamp("off"))).toBe(true); // HA has not applied "on" yet: "off" must still go out
    expect(confirmed(back, lamp("off"), false)).toBe(false); // nor is it done until "off" was sent
  });

  it("confirms only when the last command matches the wish and HA reports it", () => {
    const it1 = { ...intentFor(lamp("on", 70), { entityId: "light.desk", action: "brightness", value: 40 }, 0)!, sent: { state: "on", brightness: 40 } };
    expect(confirmed(it1, lamp("on", 70), false)).toBe(false);
    expect(confirmed(it1, lamp("on", 39), true)).toBe(false); // still in flight
    expect(confirmed(it1, lamp("on", 39), false)).toBe(true); // HA's 0–255 rounding is tolerated
  });

  it("does not predict one-shot actions", () => {
    const scene: HaEntity = { id: "scene.movie", name: "Movie", domain: "scene", state: "scening" };
    expect(intentFor(scene, { entityId: "scene.movie", action: "toggle" }, 0)).toBeNull();
  });
});
