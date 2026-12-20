import { describe, expect, it } from "vitest";
import { createMission } from "./factories";
import { distanceBetween } from "./missionRules";
import { deployTargetRadars, TARGET_FIRE_CONTROL_MARGIN } from "./targetDefense";
import type { MissionTarget, RadarState } from "./types";

function verify(radars: RadarState[], targets: MissionTarget[], base: { x: number; y: number }) {
  for (const target of targets) {
    expect(radars.some((radar) => radar.type === "FIRE_CONTROL" &&
      distanceBetween(radar.position, target.position) + target.attackRadius + TARGET_FIRE_CONTROL_MARGIN <= radar.range)).toBe(true);
  }
  for (const [index, radar] of radars.entries()) {
    const distances = targets.map((target) => distanceBetween(radar.position, target.position));
    expect(Math.min(...distances)).toBeGreaterThanOrEqual(60);
    expect(Math.min(...distances)).toBeLessThanOrEqual(radar.range);
    if (radar.type === "FIRE_CONTROL") expect(distanceBetween(base, radar.position)).toBeGreaterThan(radar.range);
    for (const other of radars.slice(0, index)) {
      const bothFire = radar.type === "FIRE_CONTROL" && other.type === "FIRE_CONTROL";
      expect(distanceBetween(other.position, radar.position)).toBeGreaterThanOrEqual(bothFire ? 150 : 100);
    }
  }
}

describe("目标周围雷达部署", () => {
  it("单目标初始任务保留部署范围，打乱原始坐标后仍能复现相同布局", () => {
    for (let index = 0; index < 100; index++) {
      const mission = createMission("TARGET-COVERAGE-" + index);
      const displaced = mission.radars.map((radar) => ({ ...radar, position: { x: 900, y: 900 } }));
      const result = deployTargetRadars(mission.seed, displaced, [mission.target]);
      expect(result).toEqual(mission.radars);
      expect(displaced.every((radar) => radar.position.x === 900)).toBe(true);
      verify(result, [mission.target], mission.aircraft.position);
      for (const radar of result) {
        expect(Math.min(radar.position.x, radar.position.y)).toBeGreaterThanOrEqual(200);
        expect(Math.max(radar.position.x, radar.position.y)).toBeLessThanOrEqual(800);
      }
    }
  });

  it("同一火控可以保护相邻目标，远处目标独立补位并使用不同扫描角", () => {
    const mission = createMission("SHARED-FIRE");
    const targets = [300, 450, 700].map((x, i) => ({
      ...mission.target, id: "T" + i, position: { x, y: i === 2 ? 700 : 300 },
    }));
    const radars = deployTargetRadars(mission.seed, mission.radars, targets);
    const guards = radars.filter((r) => r.type === "FIRE_CONTROL");
    expect(guards).toHaveLength(2);
    expect(guards[1].sweepAngleDegrees).not.toBe(guards[0].sweepAngleDegrees);
    verify(radars, targets, mission.aircraft.position);
  });

  it.each([[650, 650], [1600, 900], [2000, 1800]])("地图尺寸 %i × %i 时按目标位置部署并留在图内", (width, height) => {
    const mission = createMission("RESIZE");
    const base = { x: 100, y: height - 100 };
    const targets = [0.35, 0.65].map((ratio, index) =>
      ({ ...mission.target, id: "T" + index, position: { x: width * ratio, y: height * ratio } }));
    const radars = deployTargetRadars(mission.seed, mission.radars, targets, [base], { width, height });
    verify(radars, targets, base);
    for (const radar of radars) {
      expect(radar.position.x).toBeGreaterThanOrEqual(0);
      expect(radar.position.y).toBeGreaterThanOrEqual(0);
      expect(radar.position.x).toBeLessThanOrEqual(width);
      expect(radar.position.y).toBeLessThanOrEqual(height);
    }
  });
});
