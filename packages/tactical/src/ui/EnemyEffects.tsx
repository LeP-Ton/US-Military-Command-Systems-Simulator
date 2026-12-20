import type { PersistentEnemyState } from "../domain/types";
import { useI18n } from "../i18n/I18n";

export function EnemyEffects({ enemy }: { enemy: PersistentEnemyState }) {
  const { copy } = useI18n();
  return <>
    <span>{copy.campaign.radarCoverage} <strong>{Math.round(enemy.radarCoverageModifier * 100)}%</strong></span>
    <span>{copy.campaign.radarScan} <strong>{Math.round(enemy.radarScanRateModifier * 100)}%</strong></span>
    <span>{copy.campaign.commandLink} <strong>{Math.round(enemy.commanderCoordinationModifier * 100)}%</strong></span>
  </>;
}
