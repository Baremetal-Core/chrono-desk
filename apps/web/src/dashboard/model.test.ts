import { describe, expect, it } from "vitest";
import type { SystemStatus } from "@chrono-desk/shared";
import { haTiles, hostDevice, mockScenario, resolveLayout, rowWeights } from "./model";

const registry = { clock: { sizes: [5, 7, 12] }, weather: { sizes: [5] }, "home-assistant": { sizes: [12] } };

describe("dashboard layout", () => {
  it("uses the default layout, dropping widgets the registry does not know", () => {
    expect(resolveLayout(undefined, registry).map((w) => w.id)).toEqual(["primary-clock", "local-weather", "smart-home"]);
  });

  it("drops duplicate ids and snaps widths to supported sizes", () => {
    const layout = {
      widgets: [
        { id: "a", type: "clock", width: 8 },
        { id: "a", type: "weather", width: 5 },
        { id: "b", type: "weather", width: 3 },
      ],
    };
    expect(resolveLayout(layout, registry)).toEqual([
      { id: "a", type: "clock", width: 7, options: {} },
      { id: "b", type: "weather", width: 5, options: {} },
    ]);
  });

  it("falls back to the default layout when the stored one is invalid", () => {
    expect(resolveLayout({ widgets: [{ id: "", type: "nope", width: 40 }] }, registry)).toHaveLength(3);
  });

  it("packs rows of 12 and keeps the tallest weight per row", () => {
    const w = (width: number, weight: number) => ({ width, weight });
    expect(rowWeights([w(7, 1.5), w(5, 1.2), w(5, 1), w(7, 1), w(12, 0.8)])).toEqual([1.5, 1, 0.8]);
    expect(rowWeights([w(7, 1), w(7, 2)])).toEqual([1, 2]);
  });

  it("only accepts known mock scenarios", () => {
    expect(mockScenario("?mock=degraded")).toBe("degraded");
    expect(mockScenario("?mock=evil")).toBeNull();
    expect(mockScenario("")).toBeNull();
  });
});

describe("dashboard data mapping", () => {
  const sys: SystemStatus = {
    hostname: "falcon",
    uptimeSec: 10,
    load: [0.5, 0.4, 0.3],
    cpuPercent: null,
    cpuTempC: null,
    memTotal: 1000,
    memUsed: 250,
    diskTotal: null,
    diskUsed: null,
    nodeVersion: "v22",
    appVersion: "0.1.0",
  };

  it("never reports missing metrics as zero", () => {
    const d = hostDevice(sys, null, 123)!;
    expect(d).toMatchObject({ status: "online", cpu: null, tempC: null, disk: null, mem: 25, updatedAt: 123 });
  });

  it("marks a host whose polls fail as unreachable, not powered off", () => {
    expect(hostDevice(sys, "HTTP 502", 123)!.status).toBe("unreachable");
    expect(hostDevice(null, "HTTP 502", 0)).toBeNull();
  });

  it("maps Home Assistant entities to tiles with unavailable state", () => {
    const label = { on: "On", off: "Off", unavailable: "N/A", run: "Run" };
    const tiles = haTiles(
      [
        { id: "light.a", name: "A", domain: "light", state: "on" },
        { id: "switch.b", name: "B", domain: "switch", state: "unavailable" },
        { id: "scene.c", name: "C", domain: "scene", state: "scening" },
      ],
      label,
    );
    expect(tiles.map((t) => [t.kind, t.value, t.active, t.unavailable])).toEqual([
      ["light", "On", true, false],
      ["switch", "N/A", false, true],
      ["scene", "Run", false, false],
    ]);
  });
});
