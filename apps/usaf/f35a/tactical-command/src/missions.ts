import { deckIds } from "@usaf/fleet";
import type { Caption } from "@usaf/sim-core";
import { campaignMissionSeed, insertionPoint, stageTypes, type MissionNodeType, type Stages } from "@usaf/tactical";

export const model = "F-35A";
export const home = insertionPoint;
export const targetPlacement = {
  coordinateRatio: [0.1, 0.9],
  base: home,
  minimumBaseDistance: 600,
} as const;
export const frameIds = ["A-01", "A-02", "A-03", "A-04"] as const;
export { deckIds };
export type FrameId = typeof frameIds[number] | typeof deckIds[number];

interface Objective {
  id: string;
  title: Caption;
  integrity: number;
}

export const stages = [
  ["survey", "turnaround"], ["service", "relay"], ["fusion", "crew"], ["final"],
] as const satisfies Stages<string>;
export type MissionId = typeof stages[number][number] | "hangar" | "payload" | "screen";

const objective = (id: string, title: Caption, integrity: number): Objective => ({ id, title, integrity });

const objectives: Record<MissionId, readonly Objective[]> = {
  survey: [
    objective("S1", ["松林信号站", "Pine signal station"], 2),
    objective("S2", ["绿区中继", "Green relay"], 2),
  ],
  turnaround: [
    objective("T1", ["北区维修站", "North maintenance site"], 2),
    objective("T2", ["南区维修站", "South maintenance site"], 2),
  ],
  fusion: [
    objective("V1", ["边区信号站", "Boundary signal station"], 2),
    objective("V2", ["北岸数据站", "North data site"], 2),
  ],
  hangar: [
    objective("H1", ["沿岸设施", "Coastal site"], 3),
    objective("H2", ["南岸设施", "South coast site"], 1),
  ],
  service: [
    objective("L1", ["北区防空站", "North defense site"], 2),
    objective("L2", ["东区防空站", "East defense site"], 2),
  ],
  crew: [
    objective("C1", ["河谷站", "Valley site"], 1),
    objective("C2", ["山脊站", "Ridge site"], 2),
    objective("C3", ["港区站", "Port site"], 2),
  ],
  relay: [
    objective("D1", ["高地中继", "Hill relay"], 3),
    objective("D2", ["河口中继", "Estuary relay"], 2),
  ],
  payload: [
    objective("P1", ["北区指挥站", "North command post"], 2),
    objective("P2", ["东区指挥站", "East command post"], 2),
    objective("P3", ["南区指挥站", "South command post"], 2),
  ],
  screen: [
    objective("J1", ["外围站", "Outer station"], 3),
    objective("J2", ["东岸站", "East bank station"], 3),
  ],
  final: [
    objective("F1", ["北区核心", "North complex"], 3),
    objective("F2", ["东部节点", "East node"], 2),
    objective("F3", ["南部节点", "South node"], 2),
  ],
};

// 当前节点只指定目标，任务类型和随机种子按同一阶段、同一列取自公共战役。
const current = stages.flatMap((ids, layer) => ids.map((id, index) => ({
  id, layer, index, type: stageTypes[layer][index],
})));

const historical: { id: MissionId; type: MissionNodeType }[] = [
  { id: "hangar", type: "SEAD" }, { id: "payload", type: "COMMAND_STRIKE" }, { id: "screen", type: "STRIKE" },
];

export const missions = [...current, ...historical].map((entry) => ({ ...entry, objectives: objectives[entry.id] }));

export function missionFor(id: MissionId) {
  return missions.find((mission) => mission.id === id)!;
}

export function missionSeed(seed: string, id: MissionId) {
  const node = current.find((entry) => entry.id === id);
  return node ? campaignMissionSeed(seed, node.layer, node.index) : [seed, "A", id].join(":");
}
