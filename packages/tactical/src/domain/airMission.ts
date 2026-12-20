import { createMission } from "./factories";
import { applyCampaignEffects } from "./campaignEffects";
import { generateTargetPositions, type TargetClearance } from "../procedural/missionGenerator";
import type { IntelAccessTier } from "./intelAccess";
import type { MissionNodeType, PersistentEnemyState } from "./types";

export function prepareAirMission(seed: string, enemy: PersistentEnemyState, intelTier: IntelAccessTier,
  finalDefense?: MissionNodeType[], targetIds?: readonly string[], clearance?: TargetClearance) {
  const field = createMission(seed);
  const ids = targetIds?.length ? targetIds : [field.target.id];
  const positions = generateTargetPositions(seed, field.target.position, ids.length, clearance);
  const targets = ids.map((id, i) => ({ ...field.target, id, position: positions[i] }));
  const battlefield = applyCampaignEffects({ ...field, target: targets[0] }, enemy, {
    intelTier, finalDefense, targets,
  });
  return { battlefield, positions };
}
