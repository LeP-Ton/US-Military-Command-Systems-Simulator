import type { CampaignNode } from "./types";

export const missionTypes = ["INTEL", "STRIKE", "SEAD", "COMMAND_STRIKE", "FINAL_STRIKE"] as const;
export type MissionNodeType = typeof missionTypes[number];
export type MissionEntry = Pick<CampaignNode, "type" | "layer" | "status">;

export type MissionEffectKey = Exclude<MissionNodeType, "INTEL">
  | "INTEL_1"
  | "INTEL_2"
  | "INTEL_2_CONDITIONAL"
  | "INTEL_2_RECOVERY";

// 旧存档的 preview.effect 保留无前缀的初始研判。显示时按当前路线选择完整的本地化说明。
const verification = "补齐后续任务全部雷达，并精确核实坐标与型号";
const conditional = "完成前序情报行动后授权全域情报；若前序缺失则降为一级情报核实";

interface MissionCopy {
  missionType: Record<MissionNodeType, string>;
  effect: Record<MissionEffectKey, string>;
}

export const missionCatalog = {
  zh: {
    missionType: {
      INTEL: "情报行动",
      STRIKE: "打击",
      SEAD: "防空压制",
      COMMAND_STRIKE: "指挥打击",
      FINAL_STRIKE: "最终打击",
    },
    effect: {
      INTEL_1: "一级情报核实：" + verification,
      INTEL_2: "二级情报授权：开放全域情报，显示真实雷达覆盖与完整敌方态势",
      INTEL_2_CONDITIONAL: "二级情报候选：" + conditional,
      INTEL_2_RECOVERY: "一级情报补录：核实全部雷达坐标与型号；本次任务网络无法再授权全域情报",
      STRIKE: "打击敌雷达保障节点，降低后续雷达扫描速率",
      SEAD: "压制敌防空节点，缩小后续雷达覆盖范围",
      COMMAND_STRIKE: "打击敌指挥链，削弱后续协同搜索与联合跟踪能力",
      FINAL_STRIKE: "对最终目标实施纵深精确打击",
    },
  },
  en: {
    missionType: {
      INTEL: "INTEL",
      STRIKE: "STRIKE",
      SEAD: "SEAD",
      COMMAND_STRIKE: "COMMAND STRIKE",
      FINAL_STRIKE: "FINAL STRIKE",
    },
    effect: {
      INTEL_1: "PRIMARY INTEL: Reveal every radar in subsequent missions and verify its coordinates and type",
      INTEL_2: "SECONDARY INTEL: Authorize TOTAL INTEL with true radar coverage and complete enemy-system state",
      INTEL_2_CONDITIONAL: "SECONDARY INTEL CANDIDATE: Complete the prior INTEL mission to authorize TOTAL INTEL; otherwise this mission falls back to primary identification",
      INTEL_2_RECOVERY: "PRIMARY INTEL RECOVERY: Verify all radar coordinates and types; TOTAL INTEL can no longer be authorized in this mission network",
      STRIKE: "Strike radar-support infrastructure to reduce subsequent radar scan rate",
      SEAD: "Suppress air-defense nodes to reduce subsequent radar coverage",
      COMMAND_STRIKE: "Disrupt the command chain to weaken coordinated search and joint tracking",
      FINAL_STRIKE: "Conduct a deep precision strike against the final objective",
    },
  },
} as const satisfies Record<"zh" | "en", MissionCopy>;

// 只看更早阶段，避免第二次情报完成后把第一项的历史说明改成二级授权。
export function missionEffectKey(nodes: readonly MissionEntry[], selected: MissionEntry): MissionEffectKey {
  if (selected.type !== "INTEL") return selected.type;
  const prior = nodes.filter((node) => node.type === "INTEL" && node.layer < selected.layer);
  if (!prior.length) return "INTEL_1";
  if (prior.some((node) => node.status === "COMPLETED")) return "INTEL_2";
  return prior.every((node) => node.status === "EXPIRED") ? "INTEL_2_RECOVERY" : "INTEL_2_CONDITIONAL";
}

export function initialMissionEffect(type: MissionNodeType, intelOrdinal: number): string {
  if (type !== "INTEL") return missionCatalog.zh.effect[type];
  return intelOrdinal === 1 ? verification : conditional;
}
