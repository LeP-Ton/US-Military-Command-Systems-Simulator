import { buildNetwork } from "../domain/campaignNetwork";
import type { CampaignNode, CampaignState, MissionNodeType, MissionSession } from "../domain/types";
import { campaignBalance } from "../domain/campaignBalance";
import { initialMissionEffect } from "../domain/missionCatalog";
import { generateMissionContent } from "./missionGenerator";

export const stageTypes: readonly (readonly MissionNodeType[])[] = [
  ["INTEL", "STRIKE"],
  ["SEAD", "COMMAND_STRIKE"],
  ["INTEL", "STRIKE"],
  ["FINAL_STRIKE"],
];

export function missionPreview(seed: string) {
  return battlefieldPreview(generateMissionContent(seed));
}

export function battlefieldPreview(generated: Pick<MissionSession, "radars" | "weather">) {
  return {
    radarDensity: generated.radars.length,
    weather: generated.weather.map((cell) => cell.kind).join(" + "),
  };
}

export function campaignMissionSeed(seed: string, layer: number, index: number) {
  return `${seed}:C${layer}-${index}`;
}

export function generateCampaign(seed: string): CampaignState {
  const stages = stageTypes.map((types, layer) => types.map((_, index) => `C${layer}-${index}`));
  const network = buildNetwork(stages);
  let intelOrdinal = 0;
  const nodes = network.nodes.map(({ id, layer, index, position, status }): CampaignNode => {
    const type = stageTypes[layer][index];
    const missionSeed = campaignMissionSeed(seed, layer, index);
    if (type === "INTEL") {
      intelOrdinal += 1;
      if (intelOrdinal > campaignBalance.maxIntelMissions) {
        throw new Error(`任务网络最多允许 ${campaignBalance.maxIntelMissions} 个 INTEL 节点`);
      }
    }
    return {
      id, type, status, layer, position,
      missionSeed,
      preview: {
        ...missionPreview(missionSeed),
        effect: initialMissionEffect(type, intelOrdinal),
      },
    };
  });
  const { edges } = network;
  return { seed: `${seed}-CAMPAIGN`, nodes, edges };
}
