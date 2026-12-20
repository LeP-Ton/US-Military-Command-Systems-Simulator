import { battlefieldPreview } from "../procedural/campaignGenerator";
import { EnemyEffects } from "./EnemyEffects";
import type { MissionEntry } from "../domain/missionCatalog";
import { CampaignNetwork, type NetworkNode } from "./CampaignNetwork";
import { useMemo, useState } from "react";
import type { MissionDebrief, MissionSession, RunState } from "../domain/types";
import type { GameAction } from "../game/gameReducer";
import { getIntelAccessTier } from "../domain/intelAccess";
import { prepareCampaignMission } from "../game/gameReducer";
import { useI18n } from "../i18n/I18n";
import { IntelAccessIndicator, MissionBriefing } from "./MissionBriefing";

interface CampaignMapProps {
  state: RunState;
  dispatch: (action: GameAction) => void;
  onLaunch: () => void;
  onPreview: (mission: MissionSession) => void;
  onDebrief: (debrief: MissionDebrief) => void;
}

export function CampaignMap({ state, dispatch, onLaunch, onPreview, onDebrief }: CampaignMapProps) {
  const firstAvailable = state.campaign.nodes.find((node) => node.status === "AVAILABLE");
  const [selectedId, setSelectedId] = useState(
    state.campaign.currentNodeId ?? firstAvailable?.id ?? state.campaign.nodes[0]?.id ?? "",
  );
  const selected = useMemo(
    () => state.campaign.nodes.find((node) => node.id === selectedId) ?? firstAvailable,
    [firstAvailable, selectedId, state.campaign.nodes],
  );
  const previewMission = useMemo(() => selected ? prepareCampaignMission(state, selected) : undefined, [selected, state]);
  const selectedDebrief = selected ? state.missionDebriefs[selected.id] : undefined;
  return <AirCampaignNetwork
    nodes={state.campaign.nodes} edges={state.campaign.edges} enemy={state.enemyState} status={state.status}
    selectedId={selected?.id} onSelect={setSelectedId} preview={previewMission}
    onLaunch={() => {
      if (!selected) return;
      dispatch({ type: "SELECT_CAMPAIGN_NODE", nodeId: selected.id });
      onLaunch();
    }}
    onPreview={() => previewMission && onPreview(previewMission)}
    onDebrief={selectedDebrief ? () => onDebrief(selectedDebrief) : undefined}
  />;
}

type AirNode = Omit<NetworkNode, "label" | "layer"> & MissionEntry;

interface AirCampaignProps {
  nodes: readonly AirNode[];
  edges: RunState["campaign"]["edges"];
  enemy: RunState["enemyState"];
  status: RunState["status"];
  selectedId?: string;
  preview?: MissionSession;
  onSelect: (id: string) => void;
  onLaunch: () => void;
  onPreview: () => void;
  onDebrief?: () => void;
}

export function AirCampaignNetwork({ nodes, edges, enemy, status, selectedId, preview,
  onSelect, onLaunch, onPreview, onDebrief }: AirCampaignProps) {
  const { copy } = useI18n();
  const selected = nodes.find((node) => node.id === selectedId);
  const completed = selected?.status === "COMPLETED";
  const locked = selected?.status === "LOCKED";
  const canRetry = selected?.status === "FAILED" && status !== "VICTORY";
  const terminated = status === "DEFEAT" && !canRetry && !nodes.some((node) => node.status === "AVAILABLE");
  const action = completed ? onDebrief : locked ? onPreview
    : selected?.status === "AVAILABLE" || canRetry ? onLaunch : undefined;
  return <CampaignNetwork
    nodes={nodes.map((node) => ({ ...node, label: copy.enums.missionType[node.type] }))}
    edges={edges} selectedId={selectedId} onSelect={onSelect}
    resources={<>
      <IntelAccessIndicator tier={getIntelAccessTier({ nodes })} />
      <EnemyEffects enemy={enemy} />
    </>}
    preview={selected && preview && <>
      <MissionBriefing nodes={nodes} selected={selected} code={selected.code ?? selected.id}
        preview={battlefieldPreview(preview)} />
      <button className="primary-button" data-tutorial="mission-entry" disabled={!action} onClick={action}>
        {completed ? onDebrief ? copy.campaign.debriefMission : copy.campaign.missionCompleted
          : status === "VICTORY" ? copy.campaign.networkCompleted
          : terminated ? copy.campaign.networkTerminated
          : locked ? copy.campaign.previewMission : copy.campaign.planMission}
      </button>
    </>}
  />;
}
