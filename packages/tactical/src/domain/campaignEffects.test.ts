import { describe, expect, it } from "vitest";
import { applyCampaignEffects, campaignEffects, initialEnemyState } from "./campaignEffects";
import { createFleetBattlefield } from "./fleet";
import { generateRadarIntel } from "./intelSystem";

describe("公共任务影响", () => {
  it("三种影响独立叠加，情报和终局不重复削弱防空，连乘受下限保护", () => {
    expect(campaignEffects(["INTEL", "FINAL_STRIKE"])).toEqual(initialEnemyState());
    expect(campaignEffects(["STRIKE", "STRIKE", "SEAD", "COMMAND_STRIKE"])).toEqual({
      radarScanRateModifier: 0.81, radarCoverageModifier: 0.9, commanderCoordinationModifier: 0.65,
    });
    expect(campaignEffects(Array(10).fill(["STRIKE", "SEAD", "COMMAND_STRIKE"]).flat())).toEqual({
      radarScanRateModifier: 0.65, radarCoverageModifier: 0.55, commanderCoordinationModifier: 0.45,
    });
  });

  it("一级核实位置和型号，二级关闭全域情报后沿用一级报告，覆盖范围仍按基线估算", () => {
    const field = createFleetBattlefield("RADAR-TIERS");
    const reports = (intelTier: 0 | 1 | 2) =>
      applyCampaignEffects(field, initialEnemyState(), { intelTier }).radarIntel;
    const limited = reports(0);
    const verified = reports(1);
    expect(verified).toEqual(field.radars.map((radar, index) => ({
      radarId: radar.id, radarType: radar.type, level: "CONFIRMED",
      estimatedPosition: radar.position, positionErrorRadius: 0, estimatedRange: limited[index].estimatedRange,
    })));
    expect(reports(2)).toEqual(verified);
  });

  it("影响相对篇章基础战场应用，覆盖变化后同步重建玩家报告，不修改输入", () => {
    const field = createFleetBattlefield("EFFECTS");
    const adjusted = applyCampaignEffects(field, campaignEffects(["STRIKE", "SEAD", "COMMAND_STRIKE"]));
    expect(field.radarScanRateModifier).toBe(0.7);
    expect(adjusted.radarScanRateModifier).toBeCloseTo(0.63);
    expect(adjusted.commanderCoordinationModifier).toBeCloseTo(0.65);
    expect(adjusted.radars.map((radar) => radar.range)).toEqual(field.radars.map((radar) => radar.range * 0.9));
    expect(adjusted.radarIntel).toEqual(generateRadarIntel(field.seed, adjusted.radars));
  });
});
