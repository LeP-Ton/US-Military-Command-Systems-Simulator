import { createMission } from "./factories";
import { applyCampaignEffects } from "./campaignEffects";
import { generateTargetPositions, type TargetPlacement } from "../procedural/missionGenerator";
import type { IntelAccessTier } from "./intelAccess";
import type { MissionNodeType, PersistentEnemyState } from "./types";

export function prepareAirMission(seed: string, enemy: PersistentEnemyState, intelTier: IntelAccessTier,
  finalDefense?: MissionNodeType[], targetIds?: readonly string[], placement?: TargetPlacement) {
  const field = createMission(seed);
  const ids = targetIds?.length ? targetIds : [field.target.id];
  const positions = generateTargetPositions(seed, field.target.position, ids.length, placement);
  const targets = ids.map((id, i) => ({ ...field.target, id, position: positions[i] }));
  const battlefield = applyCampaignEffects({ ...field, target: targets[0] }, enemy, {
    intelTier, finalDefense, targets, bases: placement && [placement.base], acceptsRadar: placement?.acceptsRadar,
  });
  return { battlefield, positions };
}
