import { describe, expect, it } from "vitest";
import { mapPurifier, purifierService, purifierState } from "../src/purifier.js";

const P = "xiaomi_sg_650241923_cpa4";
const N = "Xiaomi Smart Air Purifier 4 Compact";
// The entities Xiaomi Home creates for a Smart Air Purifier 4 Compact (from a real installation).
const ents = [
  { entity_id: `switch.${P}_on_p_2_1`, state: "on", attributes: { friendly_name: `${N}  Air Purifier Switch Status`, device_class: "switch" } },
  { entity_id: `select.${P}_mode_p_2_4`, state: "Auto", attributes: { friendly_name: `${N}  Air Purifier Mode`, options: ["Auto", "Sleep", "Manual"] } },
  { entity_id: `number.${P}_favorite_level_p_9_11`, state: "14", attributes: { friendly_name: `${N} * custom-service favorite-level`, min: 0, max: 14, step: 1 } },
  { entity_id: `number.${P}_aqi_updata_heartbeat_p_11_4`, state: "300", attributes: { friendly_name: `${N} * aqi aqi-updata-heartbeat`, min: 0, max: 65535 } },
  { entity_id: `select.${P}_brightness_p_13_2`, state: "Dim", attributes: { friendly_name: `${N}  Screen Screen brightness`, options: ["Off", "Dim", "On"] } },
  { entity_id: `select.${P}_country_code_p_9_10`, state: "EU", attributes: { friendly_name: `${N} * custom-service country-code`, options: ["CN", "EU"] } },
  { entity_id: `sensor.${P}_fault_p_2_2`, state: "No Faults", attributes: { friendly_name: `${N}  Air Purifier Device Fault`, device_class: "enum" } },
  { entity_id: `sensor.${P}_pm2_5_density_p_3_4`, state: "8", attributes: { friendly_name: `${N}  Environment PM2.5`, unit_of_measurement: "μg/m³", device_class: "pm25" } },
  { entity_id: `sensor.${P}_filter_life_level_p_4_1`, state: "96", attributes: { friendly_name: `${N}  Filter Filter Life Level`, unit_of_measurement: "%" } },
  { entity_id: `sensor.${P}_filter_used_time_p_4_3`, state: "280", attributes: { friendly_name: `${N}  Filter Filter Used Time`, unit_of_measurement: "h" } },
  { entity_id: `sensor.${P}_filter_left_time_p_4_4`, state: "280", attributes: { friendly_name: `${N}  Filter Filter Left Time`, unit_of_measurement: "d" } },
  { entity_id: `switch.${P}_alarm_p_6_1`, state: "on", attributes: { friendly_name: `${N}  Alarm Alarm`, device_class: "switch" } },
  { entity_id: `switch.${P}_physical_controls_locked_p_8_1`, state: "off", attributes: { friendly_name: `${N}  Physical Control Locked Physical Control Locked`, device_class: "switch" } },
  { entity_id: `button.${P}_reset_filter_life_a_4_1`, state: "unknown", attributes: { friendly_name: `${N}  Filter Reset Filter Life` } },
];

describe("air purifier from a device's entities", () => {
  const map = mapPurifier(ents, N)!;
  it("recognises every role of a Xiaomi Home purifier", () => {
    expect(map).toEqual({
      name: N,
      power: `switch.${P}_on_p_2_1`,
      mode: `select.${P}_mode_p_2_4`,
      level: `number.${P}_favorite_level_p_9_11`,
      pm25: `sensor.${P}_pm2_5_density_p_3_4`,
      filterLife: `sensor.${P}_filter_life_level_p_4_1`,
      filterDays: `sensor.${P}_filter_left_time_p_4_4`,
      brightness: `select.${P}_brightness_p_13_2`,
      childLock: `switch.${P}_physical_controls_locked_p_8_1`,
      buzzer: `switch.${P}_alarm_p_6_1`,
      fault: `sensor.${P}_fault_p_2_2`,
      resetFilter: `button.${P}_reset_filter_life_a_4_1`,
    });
    expect(mapPurifier(ents.filter((e) => !e.entity_id.includes("pm2_5")), N)).toBeNull(); // not a purifier without PM2.5
  });

  it("reads the state and builds validated service calls", () => {
    const st = purifierState(map, new Map(ents.map((e) => [e.entity_id, e])));
    expect(st).toMatchObject({ available: true, power: true, mode: "Auto", modes: ["Auto", "Sleep", "Manual"], level: 14, levelMax: 14, pm25: 8, filterLife: 96, filterDays: 280, brightness: "Dim", childLock: false, buzzer: true, fault: "No Faults", canResetFilter: true });
    expect(purifierService(map, { action: "mode", value: "Sleep" }, st)).toEqual({ domain: "select", service: "select_option", data: { entity_id: map.mode, option: "Sleep" } });
    expect(purifierService(map, { action: "level", value: 7 }, st)).toEqual({ domain: "number", service: "set_value", data: { entity_id: map.level, value: 7 } });
    expect(purifierService(map, { action: "power", value: false }, st).service).toBe("turn_off");
    expect(() => purifierService(map, { action: "mode", value: "Turbo" }, st)).toThrow();
    expect(() => purifierService(map, { action: "level", value: 99 }, st)).toThrow();
  });
});
