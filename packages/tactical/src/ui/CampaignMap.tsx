import { EnemyEffects } from "./EnemyEffects";
import { CampaignNetwork } from "./CampaignNetwork";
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
  const { copy } = useI18n();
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
  const hasAvailableNode = state.campaign.nodes.some((node) => node.status === "AVAILABLE");
  const canRetryFailedNode = selected?.status === "FAILED" && state.status !== "VICTORY";
  // FAILED 表示上次执行结果，同时也是合法重试入口；AVAILABLE 节点仍可改选。
  const canContinueRun = state.status === "ACTIVE" || hasAvailableNode || canRetryFailedNode;
  return <CampaignNetwork
    nodes={state.campaign.nodes.map((node) => ({ ...node, label: copy.enums.missionType[node.type] }))}
    edges={state.campaign.edges} selectedId={selected?.id} onSelect={setSelectedId}
    resources={<>
      <IntelAccessIndicator tier={getIntelAccessTier(state.campaign)} />
      <EnemyEffects enemy={state.enemyState} />
    </>}
    preview={selected && <>
      <MissionBriefing nodes={state.campaign.nodes} selected={selected} code={selected.id} preview={selected.preview} />
      <button
        className="primary-button"
        data-tutorial="mission-entry"
        disabled={(selected.status === "COMPLETED" && !selectedDebrief)
          || (selected.status !== "LOCKED" && selected.status !== "COMPLETED"
            && ((selected.status !== "AVAILABLE" && !canRetryFailedNode) || !canContinueRun))}
        onClick={() => {
          if (selected.status === "LOCKED") { if (previewMission) onPreview(previewMission); return; }
          if (selected.status === "COMPLETED") { if (selectedDebrief) onDebrief(selectedDebrief); return; }
          dispatch({ type: "SELECT_CAMPAIGN_NODE", nodeId: selected.id });
          onLaunch();
        }}
      >
        {selected.status === "COMPLETED"
          ? selectedDebrief ? copy.campaign.debriefMission : copy.campaign.missionCompleted
          : state.status === "VICTORY"
          ? copy.campaign.networkCompleted
          : state.status === "DEFEAT" && !canContinueRun
            ? copy.campaign.networkTerminated
            : selected.status === "LOCKED" ? copy.campaign.previewMission : copy.campaign.planMission}
      </button>
    </>}
  />;
}
