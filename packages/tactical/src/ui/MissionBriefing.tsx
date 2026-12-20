import { campaignBalance } from "../domain/campaignBalance";
import { getIntelAccessTier, type IntelAccessTier } from "../domain/intelAccess";
import { missionEffectKey, type MissionEntry } from "../domain/missionCatalog";
import type { CampaignNode } from "../domain/types";
import { useI18n } from "../i18n/I18n";

export function IntelAccessIndicator({ tier }: { tier: IntelAccessTier }) {
  const { copy } = useI18n();
  return <span>{copy.campaign.intelAccess} <strong>{tier}/{campaignBalance.maxIntelMissions}</strong></span>;
}

interface BriefingProps {
  nodes: readonly MissionEntry[];
  selected: MissionEntry;
  code: string;
  preview: Pick<CampaignNode["preview"], "radarDensity" | "weather">;
}

export function MissionBriefing({ nodes, selected, code, preview }: BriefingProps) {
  const { copy } = useI18n();
  const tier = getIntelAccessTier({ nodes });
  const weather = preview.weather.split(" + ").map((kind) =>
    copy.enums.weatherKind[kind as keyof typeof copy.enums.weatherKind] ?? kind).join(" + ");
  return <>
    <span className="section-kicker">{copy.campaign.previewKicker}</span>
    <h3>{copy.enums.missionType[selected.type]}</h3>
    <dl>
      <div><dt>{copy.campaign.missionCode}</dt><dd>{code}</dd></div>
      <div><dt>{copy.campaign.estimatedRadars}</dt><dd>{preview.radarDensity}</dd></div>
      <div><dt>{copy.campaign.weather}</dt><dd>{weather}</dd></div>
    </dl>
    <p>{copy.campaign.effect[missionEffectKey(nodes, selected)]}{copy.common.sentencePeriod}</p>
    <p>{tier === 0 ? copy.campaign.limitedIntelligence
      : tier === 1 ? copy.campaign.radarIdentificationVerified : copy.campaign.totalIntelligenceAccess}</p>
    {selected.type === "FINAL_STRIKE" && <p>{copy.campaign.finalStrikeWarning}</p>}
  </>;
}
