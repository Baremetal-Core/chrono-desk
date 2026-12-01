import { describe, expect, it } from "vitest";
import { haTiles, mockScenario, resolveLayout, rowWeights, rowSpecs, withEnergy } from "./model";
import { dialFraction } from "./HomeControls";
import { compactMix } from "./widgets";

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
  it("maps typed Home Assistant entities to tiles", () => {
    const label = { on: "On", off: "Off", unavailable: "N/A", run: "Run", home: "Home", away: "Away", detected: "Detected", clear: "Clear", hvac: (m: string) => `[${m}]` };
    const tiles = haTiles(
      [
        { id: "light.a", name: "A", domain: "light", state: "on", brightness: 40, dimmable: true },
        { id: "switch.b", name: "B", domain: "switch", state: "unavailable" },
        { id: "scene.c", name: "C", domain: "scene", state: "scening" },
        { id: "sensor.p", name: "P", domain: "sensor", state: "321.456", unit: "W", deviceClass: "power" },
        { id: "sensor.e", name: "E", domain: "sensor", state: "2.81", unit: "kWh" },
        { id: "sensor.pm", name: "PM", domain: "sensor", state: "12", unit: "µg/m³", deviceClass: "pm25" },
        { id: "climate.ac", name: "AC", domain: "climate", state: "cool", currentTemp: 26.5, targetTemp: 24 },
        { id: "person.me", name: "Me", domain: "person", state: "not_home" },
        { id: "binary_sensor.m", name: "M", domain: "binary_sensor", state: "on", deviceClass: "motion" },
      ],
      label,
    );
    expect(tiles.map((t) => [t.kind, t.value, t.detail ?? null, t.active, t.toggleable])).toEqual([
      ["light", "On", "40%", true, true],
      ["switch", "N/A", null, false, false],
      ["scene", "Run", null, false, true],
      ["power", "321.5 W", null, false, false],
      ["energy", "2.8 kWh", null, false, false],
      ["air", "12 µg/m³", null, false, false],
      ["climate", "26.5°", "[cool] · 24°", true, true],
      ["presence", "Away", null, false, false],
      ["presence", "Detected", null, true, false],
    ]);
  });
});

describe("row sizing", () => {
  it("keeps the largest weight and minimum height per packed row", () => {
    const rows = rowSpecs([
      { width: 7, weight: 1.45, min: 220 },
      { width: 5, weight: 1.2, min: 240 },
      { width: 12, weight: 0.9, min: 250 },
    ]);
    expect(rows).toEqual([
      { weight: 1.45, min: 240 },
      { weight: 0.9, min: 250 },
    ]);
  });
});

describe("thermostat dial", () => {
  // viewBox 300×300, centre (150,150); the 270° arc opens at the bottom.
  it("maps pointer positions to the 0–1 range of the arc", () => {
    expect(dialFraction(150 + 100 * Math.cos((135 * Math.PI) / 180), 150 + 100 * Math.sin((135 * Math.PI) / 180))).toBeCloseTo(0); // bottom-left start
    expect(dialFraction(150, 20)).toBeCloseTo(0.5); // top
    expect(dialFraction(150 + 100 * Math.cos(Math.PI / 4), 150 + 100 * Math.sin(Math.PI / 4))).toBeCloseTo(1); // bottom-right end
  });
  it("snaps the gap at the bottom to the nearer end", () => {
    expect(dialFraction(140, 290)).toBe(0);
    expect(dialFraction(160, 290)).toBe(1);
  });
});

describe("energy widget placement", () => {
  const base = [
    { id: "m", type: "now-playing" as const, width: 5, options: {} },
    { id: "i", type: "infrastructure" as const, width: 7, options: {} },
    { id: "h", type: "home-assistant" as const, width: 12, options: {} },
  ];
  it("goes between Now playing and the next card, which gives up the columns", () => {
    expect(withEnergy(base, true).map((w) => `${w.type}:${w.width}`)).toEqual(["now-playing:5", "energy:3", "infrastructure:4", "home-assistant:12"]);
  });
  it("disappears when disabled and keeps a placement the user chose", () => {
    const own = [...base, { id: "e", type: "energy" as const, width: 6, options: {} }];
    expect(withEnergy(own, false).map((w) => w.type)).toEqual(["now-playing", "infrastructure", "home-assistant"]);
    expect(withEnergy(own, true)).toBe(own);
  });
  it("gets its own row when there is no room next to Now playing", () => {
    expect(withEnergy([base[2]!], true).map((w) => `${w.type}:${w.width}`)).toEqual(["home-assistant:12", "energy:12"]);
  });
});

describe("dashboard clock mix", () => {
  it("maps the clock screen's mix faces to compact faces and rotates at its period", () => {
    const faces = ["flip", "sevenSeg", "digital", "analog"] as const; // sevenSeg and digital share the digital face
    expect([0, 5, 10, 15].map((m) => compactMix(faces, 5, m))).toEqual(["flip", "digital", "analog", "flip"]);
    expect(compactMix([], 5, 0)).toBe("flip"); // nothing selected: all compact faces take turns
  });
});
