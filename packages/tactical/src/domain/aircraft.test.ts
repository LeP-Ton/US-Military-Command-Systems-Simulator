import { describe, expect, it } from "vitest";
import { aircraftProfiles } from "../config/aircraftProfiles";
import { createAircraft } from "./aircraft";
import { advanceFlight } from "./battlefield";
import { createMission } from "./factories";
import { createFlightPlan } from "./fleet";
import { canStrike } from "./missionRules";

describe("机型性能与公共攻击区", () => {
  it.each([
    ["F117", 3.6, 2000, 1],
    ["F35A", 4, 2600, 2],
    ["F35B", 4, 1950, 1],
  ] as const)("%s 按机型推进，攻击边界为 50 u 且空载无法攻击", (model, speed, range, payload) => {
    const start = { x: 100, y: 100 };
    const aircraft = createAircraft(model, start);
    const route = createFlightPlan(start, undefined, { x: 500, y: 100 });
    expect(aircraftProfiles[model].detectability).toBe(1);
    expect(aircraft).toMatchObject({ speed, fuelRemaining: range, fuelCapacity: range, payloadRemaining: payload });
    const next = advanceFlight({ ...aircraft, speed: 0 }, route, [], 1);
    expect(next.aircraft.position.x).toBeCloseTo(100 + speed);
    expect(next.aircraft.fuelRemaining).toBeCloseTo(range - speed);
    const target = { ...createMission("BOUNDARY", model).target, position: { x: 150, y: 100 } };
    expect(target.attackRadius).toBe(50);
    expect(canStrike(aircraft, target)).toBe(true);
    expect(canStrike({ ...aircraft, payloadRemaining: 0 }, target)).toBe(false);
    expect(canStrike(aircraft, { ...target, position: { x: 150.01, y: 100 } })).toBe(false);
  });
});
