import { campaignBalance as balance } from "./campaignBalance";
import { applyFinalStrikeDefense } from "./finalStrike";
import { radarReportsForTier, type IntelAccessTier } from "./intelAccess";
import { deployTargetRadars } from "./targetDefense";
import type { MissionNodeType, MissionSession, MissionTarget, PersistentEnemyState, Vector2 } from "./types";

export function initialEnemyState(): PersistentEnemyState {
  return { radarCoverageModifier: 1, radarScanRateModifier: 1, commanderCoordinationModifier: 1 };
}

// 只传入已成功结算的任务。情报权限和区域报告另行计算。
export function applyMissionEffect(enemy: PersistentEnemyState, type: MissionNodeType): PersistentEnemyState {
  switch (type) {
    case "STRIKE":
      return { ...enemy, radarScanRateModifier: Math.max(balance.radarScanRateFloor,
        enemy.radarScanRateModifier * balance.strikeRadarScanRateMultiplier) };
    case "SEAD":
      return { ...enemy, radarCoverageModifier: Math.max(balance.radarCoverageFloor,
        enemy.radarCoverageModifier * balance.seadRadarCoverageMultiplier) };
    case "COMMAND_STRIKE":
      return { ...enemy, commanderCoordinationModifier: Math.max(balance.commanderCoordinationFloor,
        enemy.commanderCoordinationModifier * balance.commandCoordinationMultiplier) };
    default:
      return enemy;
  }
}

export function campaignEffects(completed: readonly MissionNodeType[]) {
  return completed.reduce(applyMissionEffect, initialEnemyState());
}

interface BattlefieldOptions {
  finalDefense?: MissionNodeType[];
  targets?: readonly MissionTarget[];
  bases?: readonly Vector2[];
  acceptsRadar?: (point: Vector2) => boolean;
  intelTier?: IntelAccessTier;
}

// 作用于尚未出动的基础战场，避免读档或换机时重复累计。终局增援先部署，再生成情报。
export function applyCampaignEffects(
  field: MissionSession, enemy: PersistentEnemyState, options: BattlefieldOptions = {},
): MissionSession {
  const adjusted = {
    ...field,
    radars: field.radars.map((radar) => ({ ...radar, range: radar.range * enemy.radarCoverageModifier })),
    radarScanRateModifier: field.radarScanRateModifier * enemy.radarScanRateModifier,
    commanderCoordinationModifier: field.commanderCoordinationModifier * enemy.commanderCoordinationModifier,
  };
  const deployed = options.finalDefense
    ? applyFinalStrikeDefense(adjusted, {
      completedNodeTypes: options.finalDefense, targets: options.targets, bases: options.bases, acceptsRadar: options.acceptsRadar,
    }) : adjusted;
  const radars = !options.finalDefense && options.targets
    ? deployTargetRadars(deployed.seed, deployed.radars, options.targets, options.bases, undefined, options.acceptsRadar) : deployed.radars;
  const radarIntel = radarReportsForTier(field.seed, radars, options.intelTier ?? 0);
  return { ...deployed, radars, radarIntel };
}
