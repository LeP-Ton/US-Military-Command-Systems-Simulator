import { describe, expect, it } from "vitest";
import { localeCatalogs } from "../../../tactical/src/i18n/I18n";
import { createRun } from "../game/gameReducer";
import { displayRadars } from "./displayRadar";

describe("三代地图雷达标注权限", () => {
  it("普通视图不读取真实站点，不给未知站点留位，不推算缺失范围", () => {
    const mission = createRun("ATLAS").currentMission!;
    const report = { ...mission.radarIntel[0], estimatedPosition: { x: 22, y: 55 }, estimatedRange: undefined };
    const sites = displayRadars({
      get radars(): typeof mission.radars { throw new Error("读取了真实站点"); },
      radarIntel: [report, { ...report, radarId: "HIDDEN", estimatedPosition: undefined }],
    }, false, localeCatalogs.zh);
    expect(sites).toHaveLength(1);
    expect(sites[0].position).toEqual(report.estimatedPosition);
    expect(sites[0].range).toBeUndefined();
    expect(sites[0].sweep).toBeUndefined();
  });

  it("已确认的位置仍不提供波束，全景视图才允许读取实时方向", () => {
    const mission = createRun("ATLAS").currentMission!;
    const radar = mission.radars[0];
    mission.radarIntel = [{ radarId: radar.id, radarType: radar.type, level: "CONFIRMED",
      estimatedPosition: radar.position, positionErrorRadius: 0, estimatedRange: radar.range }];
    const [confirmed] = displayRadars(mission, false, localeCatalogs.en);
    expect(confirmed.confirmed).toBe(true);
    expect(confirmed.sweep).toBeUndefined();
    expect(displayRadars(mission, true, localeCatalogs.en)[0].sweep).toBe(radar.sweepAngleDegrees);
  });
});
