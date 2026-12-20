import { campaignBalance } from "./campaignBalance";
import type { MissionEntry } from "./missionCatalog";
import type { RadarIntelReport, RadarState } from "./types";
import { generateRadarIntel } from "./intelSystem";

export type IntelAccessTier = 0 | 1 | 2;

export function getIntelAccessTier(campaign: { nodes: readonly Pick<MissionEntry, "status" | "type">[] }): IntelAccessTier {
  return Math.min(
    campaignBalance.maxIntelMissions,
    campaign.nodes.filter((node) => node.type === "INTEL" && node.status === "COMPLETED").length,
  ) as IntelAccessTier;
}

export function hasTotalIntel(tier: IntelAccessTier) {
  return tier === campaignBalance.maxIntelMissions;
}

// 一级只确认坐标和型号。真实覆盖与内部态势由二级全域视角控制，关闭全域视角仍看估计范围。
export function radarReportsForTier(seed: string, radars: readonly RadarState[], tier: IntelAccessTier): RadarIntelReport[] {
  const reports = generateRadarIntel(seed, radars);
  if (tier === 0) return reports;
  return radars.map((radar, index) => ({
    radarId: radar.id, radarType: radar.type, level: "CONFIRMED",
    estimatedPosition: { ...radar.position }, positionErrorRadius: 0,
    estimatedRange: reports[index].estimatedRange,
  }));
}
