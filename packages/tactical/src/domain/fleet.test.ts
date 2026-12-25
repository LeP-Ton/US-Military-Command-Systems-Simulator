import { describe, expect, it, vi } from "vitest";
import type { AircraftModel } from "../config/aircraftProfiles";
import { SeededRandom } from "../core/SeededRandom";
import { advanceBattlefield, advanceFlight } from "./battlefield";
import { calculateDetectionFactors } from "./detectionModel";
import { createFleetBattlefield, createFlightPlan, createSortie, editFlightPlan, stepFleet } from "./fleet";
import { radarTypeProfiles } from "./radarTypes";

describe("共用战场与编队", () => {
  it.each([["F-117", 3.6], ["F-35A", 4.5], ["F-35B", 4.3]] as const)(
    "%s 按机型速度移动，天气减速不累乘，耗油按距离计算", (model, speed) => {
      const field = createFleetBattlefield("MODEL-SPEED");
      const route = createFlightPlan({ x: 150, y: 850 }, undefined, { x: 600, y: 850 });
      const sortie = createSortie(route, model);
      expect(sortie.aircraft.speed).toBe(speed);
      const storm = { ...field.weather[0], kind: "STORM" as const, x: 100, y: 800, width: 200, height: 200 };
      const slow = advanceFlight(sortie.aircraft, route, [storm], 1, model);
      expect(slow.aircraft.speed).toBeCloseTo(speed * 0.7);
      const clear = advanceFlight(slow.aircraft, slow.route, [], 1, model);
      expect(clear.aircraft.speed).toBe(speed);
      expect(clear.aircraft.position.x).toBeCloseTo(150 + speed * 1.7);
      expect(sortie.aircraft.fuelRemaining - clear.aircraft.fuelRemaining).toBeCloseTo(speed * 1.7);
    },
  );

  it("每架次跳过已攻击的目标，空载经过第三个目标不再投弹", () => {
    const origin = { x: 100, y: 900 };
    const flight = createSortie(createFlightPlan(origin, undefined, { x: 800, y: 900 }), "F-35A");
    const field = createFleetBattlefield("TWO-HITS");
    const routeTargets = ["A", "B", "C"].map((id, i) => ({
      id, position: { x: 200 + i * 200, y: 900 }, attackRadius: 50, destroyed: false,
    }));
    let sortie = flight;
    let battlefield = field;
    for (const [index, expected] of [[0, 1], [0, 1], [1, 0], [2, 0]] as const) {
      const aircraft = { ...sortie.aircraft, position: routeTargets[index].position };
      const step = stepFleet(battlefield, [{ id: "A-01", sortie: { ...sortie, aircraft }, routeTargets }], 1 / 60, "F-35A");
      sortie = step.sorties[0].sortie;
      battlefield = step.field;
      expect(sortie.aircraft.payloadRemaining).toBe(expected);
    }
    expect(sortie.attackedTargetIds).toEqual(["A", "B"]);
    expect(battlefield.events.filter((e) => e.type === "ATTACK").map((e) => e.data.targetId)).toEqual(["A", "B"]);
    expect(flight.aircraft.payloadRemaining).toBe(2);
  });

  it("不同机型在同一模拟时间得到相同天气，旧存档的瞬时速度不影响机型基准", () => {
    const field = createFleetBattlefield("SHARED-WEATHER");
    const route = createFlightPlan({ x: 150, y: 850 }, undefined, { x: 600, y: 850 });
    const sortie = createSortie(route, "F-117");
    const a = stepFleet(field, [{ id: "A-01", sortie }], 1, "F-35A");
    const b = stepFleet(field, [{ id: "B-01", sortie }], 1, "F-35B");
    expect(a.field.weather).toEqual(b.field.weather);
    expect(a.field.weather).toEqual(advanceBattlefield(field, [], 0, 1).mission.weather);
    expect(a.sorties[0].sortie.aircraft.speed / b.sorties[0].sortie.aircraft.speed).toBeCloseTo(4.5 / 4.3);
  });

  it("多机使用同一份天气和扫描时钟，航线独立推进", () => {
    const field = createFleetBattlefield("FLEET-TEST");
    const first = createSortie(createFlightPlan({ x: 150, y: 850 }, undefined, { x: 600, y: 850 }), "F-35A");
    const second = createSortie(createFlightPlan({ x: 150, y: 850 }, undefined, { x: 150, y: 450 }), "F-35A");
    const next = stepFleet(field, [{ id: "A-01", sortie: first }, { id: "A-02", sortie: second }], 1, "F-35A");
    const sameStep = advanceBattlefield(field, [{ aircraft: first.aircraft }], 0, 1);
    expect(next.field.elapsedMs).toBe(1000);
    expect(next.field.weather).toEqual(sameStep.mission.weather);
    expect(next.field.radars.map(({ scanCount }) => scanCount)).toEqual(sameStep.mission.radars.map(({ scanCount }) => scanCount));
    expect(next.sorties[0].sortie.aircraft.position.x).toBeGreaterThan(first.aircraft.position.x);
    expect(next.sorties[1].sortie.aircraft.position.y).toBeLessThan(second.aircraft.position.y);
  });

  it("在规划或飞行中插入后续航点，保持回收基地为最终锚点", () => {
    const origin = { x: 150, y: 700 };
    const target = { x: 350, y: 300 };
    const base = { x: 700, y: 500 };
    const planned = createFlightPlan(origin, target, base);
    const added = editFlightPlan(planned, { type: "ADD_WAYPOINT", position: { x: 450, y: 450 } }, true);
    expect(added.waypoints.slice(1).map(({ kind }) => kind)).toEqual(["NAVIGATION", "NAVIGATION", "RECOVERY"]);
    expect(editFlightPlan(added, { type: "MOVE_WAYPOINT", index: 1, position: origin }, true)).toBe(added);
    expect(editFlightPlan(added, { type: "REMOVE_WAYPOINT", index: 3 }, false)).toBe(added);
    expect(added.waypoints.at(-1)?.position).toEqual(base);
  });

  it("分批起飞时各自累计本轮飞行时间", () => {
    const field = createFleetBattlefield("SORTIE-TIME");
    const route = createFlightPlan({ x: 150, y: 850 }, undefined, { x: 600, y: 850 });
    const first = stepFleet(field, [{ id: "A-01", sortie: createSortie(route, "F-35A") }], 1, "F-35A");
    const second = stepFleet(first.field, [
      first.sorties[0],
      { id: "A-02", sortie: createSortie(route, "F-35A") },
      { id: "A-03", sortie: { ...createSortie(route, "F-35A"), elapsedMs: undefined } },
    ], 0.25, "F-35A");
    expect(second.field.elapsedMs).toBe(1250);
    expect(second.sorties.map(({ sortie }) => sortie.elapsedMs)).toEqual([1250, 250, undefined]);
  });

  it("F-35A 单次发现概率为 F-117 的 90%，发现后生成一致的接触", () => {
    const field = createFleetBattlefield("MODEL-DETECTION");
    const source = field.radars[0];
    const radar = {
      ...source, type: "ACQUISITION" as const, position: { x: 100, y: 100 }, range: 400,
      sweepAngleDegrees: 90, scanAccumulatorSeconds: 0,
      operator: { ...source.operator, mode: "FOCUSED_TRACK" as const, focusBearingDegrees: 90 },
    };
    const origin = { x: 150, y: 100 };
    const sortie = createSortie(createFlightPlan(origin, undefined, origin), "F-117");
    const battlefield = { ...field, radars: [radar], terrain: [], weather: [], radarScanRateModifier: 1 };
    const scanInterval = radarTypeProfiles[radar.type].scanIntervalSeconds;
    const observedAircraft = advanceFlight(sortie.aircraft, sortie.route, [], scanInterval, "F-117").aircraft;
    const baseline = calculateDetectionFactors(radar, observedAircraft, [], []).probability;
    const threshold = baseline * 0.9;
    const justBelow = threshold - 1e-6;
    const justAbove = threshold + 1e-6;

    // 固定飞机位置与发现抽样，三种机型共用同一接触误差种子。
    const scan = (model: AircraftModel, draw: number) => {
      const random = vi.spyOn(SeededRandom.prototype, "next").mockReturnValueOnce(draw);
      try {
        return stepFleet(battlefield, [{ id: "A-01", sortie }], scanInterval, model).field.radarContacts;
      } finally {
        random.mockRestore();
      }
    };

    const reference = scan("F-117", justBelow);
    expect(reference).toHaveLength(1);
    expect(scan("F-35A", justBelow)).toEqual(reference);
    expect(scan("F-35A", justAbove)).toHaveLength(0);
    expect(scan("F-117", justAbove)).toEqual(reference);
    expect(scan("F-35B", justAbove)).toEqual(reference);
  });

  it("同一批回报不会被误用于其他飞机的跟踪", () => {
    const field = createFleetBattlefield("INDEPENDENT-THREAT");
    const radar = {
      ...field.radars[0], type: "ACQUISITION" as const, position: { x: 100, y: 100 }, range: 400,
      sweepAngleDegrees: 90, scanAccumulatorSeconds: 4,
    };
    const atRisk = createSortie(createFlightPlan({ x: 150, y: 100 }, undefined, { x: 150, y: 500 }), "F-35B");
    const outside = createSortie(createFlightPlan({ x: 900, y: 900 }, undefined, { x: 900, y: 600 }), "F-35B");
    const next = stepFleet({ ...field, radars: [radar], terrain: [], weather: [] },
      [{ id: "A-01", sortie: atRisk }, { id: "A-02", sortie: outside }], 0.01, "F-35B");
    expect(next.field.radarContacts.some((contact) => contact.aircraftId === "A-01")).toBe(true);
    expect(next.field.radarContacts.every((contact) => contact.aircraftId !== "A-02")).toBe(true);
    expect(next.sorties[0].sortie.engagement.trackProgress).toBeGreaterThan(0);
    expect(next.sorties[1].sortie.engagement.trackProgress).toBe(0);
  });
});
