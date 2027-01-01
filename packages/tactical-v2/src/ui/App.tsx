import { useEffect, useState, type ComponentType } from "react";
import { useGameController, type FlightCommand } from "../game/useGameController";
import { CampaignMap } from "../../../tactical/src/ui/CampaignMap";
import { useGameAudio } from "../../../tactical/src/audio/useGameAudio";
import f117SideSilhouette from "../../../tactical/src/assets/f117-side-silhouette.png";
import { getIntelAccessTier, hasTotalIntel } from "../../../tactical/src/domain/intelAccess";
import type { MissionDebrief } from "../../../tactical/src/domain/types";
import type { MapElementSelection } from "../../../tactical/src/ui/mapSelection";
import { DebriefWorkspace } from "./workspaces/DebriefWorkspace";
import { IntelligenceWorkspace } from "./workspaces/IntelligenceWorkspace";
import { MissionWorkspace, type MissionWorkspaceProps } from "./workspaces/MissionWorkspace";
import { TerminalTopbar } from "../../../tactical/src/ui/TerminalTopbar";
import { MissionTutorial, useMissionTutorial, type TutorialContext } from "../../../tactical/src/ui/MissionTutorial";
import { useI18n } from "../../../tactical/src/i18n/I18n";
import { useEdition } from "../edition";
import { runPrefix } from "../game/gamePersistence";

function loadCampaignView(workspaceViewStorageKey: string, missionStatus: string | undefined): boolean {
  if (missionStatus === "RUNNING") return false;
  try {
    const savedView = localStorage.getItem(workspaceViewStorageKey);
    if (savedView === "TACTICAL") return false;
    if (savedView === "CAMPAIGN") return true;
  } catch {
    // 浏览器禁用存储时仍允许游戏正常启动。
  }
  return missionStatus === "PLANNING";
}

export type FlightWorkspaceProps = MissionWorkspaceProps & { dispatch: (action: FlightCommand) => void };

export function App({ Workspace = MissionWorkspace }: { Workspace?: ComponentType<FlightWorkspaceProps> }) {
  const { copy, language } = useI18n();
  const { generation } = useEdition();
  const workspaceViewStorageKey = runPrefix(generation) + ":view:v1";
  const tutorialStorageKey = runPrefix(generation) + ":mission-tutorial:v1";
  const { state, dispatch, simulation } = useGameController(generation);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [showBelief, setShowBelief] = useState(false);
  const [seedInput, setSeedInput] = useState(state.seed);
  const [campaignView, setCampaignView] = useState(() => loadCampaignView(workspaceViewStorageKey, state.currentMission?.status));
  const [intelligencePreview, setIntelligencePreview] = useState<typeof state.currentMission>();
  const [activeDebrief, setActiveDebrief] = useState<MissionDebrief>();
  const [mapSelection, setMapSelection] = useState<MapElementSelection | null>(null);
  const tutorial = useMissionTutorial(tutorialStorageKey);
  const mission = state.currentMission;
  const { volume, setVolume } = useGameAudio(mission);
  const intelAccessTier = getIntelAccessTier(state.campaign);
  const debugOverride = import.meta.env.DEV && new URLSearchParams(window.location.search).get("ai-debug") === "1";
  const canUseAiDebug = debugOverride || hasTotalIntel(intelAccessTier);
  const currentNodeId = state.campaign.currentNodeId;
  const currentNode = state.campaign.nodes.find((node) => node.id === currentNodeId);
  const currentDebrief = currentNodeId ? state.missionDebriefs[currentNodeId] : undefined;
  useEffect(() => {
    // 每次进入新的规划态（包括同节点重试）按权限恢复默认视图；任务内手动关闭后不再被 Tick 重置。
    if (mission?.status === "PLANNING") setShowBelief(hasTotalIntel(intelAccessTier));
  }, [mission?.id, mission?.status, intelAccessTier]);
  useEffect(() => { if (mission?.status === "RUNNING") setCampaignView(false); }, [mission?.status]);
  useEffect(() => {
    try {
      localStorage.setItem(workspaceViewStorageKey, campaignView ? "CAMPAIGN" : "TACTICAL");
    } catch {
      // 视图偏好保存失败不影响任务进度自动保存。
    }
  }, [campaignView, workspaceViewStorageKey]);

  if (!mission) return <main className="fatal-state">{copy.app.fatalState}</main>;

  const tutorialContext: TutorialContext = activeDebrief
    ? "DEBRIEF"
    : intelligencePreview
      ? "INTELLIGENCE"
      : campaignView
        ? "CAMPAIGN"
        : mission.status === "PLANNING" || mission.status === "RUNNING"
          ? mission.status
          : "RESULT";

  const closeDebrief = () => {
    if (activeDebrief && mission.status === "SUCCESS" && state.campaign.currentNodeId === activeDebrief.nodeId) {
      dispatch({ type: "RETURN_CAMPAIGN" });
    }
    setActiveDebrief(undefined);
    setCampaignView(true);
  };

  return <main className="app-shell">
    <TerminalTopbar title={copy.app.title + (generation === 3 ? " III" : " II")} subtitle={language === "zh" ? "美国空军 // 山地战场" : "U.S. AIR FORCE // RIDGES"}
      mark={<div className="brand-mark" aria-label={copy.app.aircraftSilhouette}><img className="brand-aircraft-silhouette" src={f117SideSilhouette} alt="" /></div>}
      seedInput={seedInput} onSeedInput={setSeedInput} volume={volume} onVolume={setVolume} onTutorial={tutorial.start}
      simulation={mission.status === "RUNNING" ? simulation : undefined}
      onInitialize={() => {
        dispatch({ type: "NEW_RUN", seed: seedInput });
        setSelectedIndex(null);
        setMapSelection(null);
        setIntelligencePreview(undefined);
        setActiveDebrief(undefined);
        setCampaignView(true);
      }}
    />

    {activeDebrief
      ? <DebriefWorkspace debrief={activeDebrief} mapSelection={mapSelection} onMapSelectionChange={setMapSelection} onClose={closeDebrief} />
      : intelligencePreview
        ? <IntelligenceWorkspace mission={intelligencePreview} showBelief={hasTotalIntel(intelAccessTier)} mapSelection={mapSelection} onMapSelectionChange={setMapSelection} onClose={() => { setIntelligencePreview(undefined); setCampaignView(true); }} />
        : campaignView
          ? <CampaignMap state={state} dispatch={dispatch} onLaunch={() => setCampaignView(false)} onPreview={(preview) => { setMapSelection(null); setIntelligencePreview({ ...preview, terrain: [] }); setCampaignView(false); }} onDebrief={(debrief) => { setActiveDebrief(debrief); setCampaignView(false); }} />
          : <Workspace
            mission={mission}
            missionType={currentNode?.type}
            selectedIndex={selectedIndex}
            onSelect={setSelectedIndex}
            dispatch={dispatch}
            showBelief={showBelief}
            canUseAiDebug={canUseAiDebug}
            onToggleBelief={() => setShowBelief((value) => !value)}
            mapSelection={mapSelection}
            onMapSelectionChange={setMapSelection}
            onOpenCampaign={() => setCampaignView(true)}
            onReturnCampaign={() => { setMapSelection(null); setCampaignView(true); }}
            onOpenDebrief={currentDebrief ? () => setActiveDebrief(currentDebrief) : undefined}
          />}
    {tutorial.active && <MissionTutorial
      key={tutorial.session}
      context={tutorialContext}
      mission={mission}
      onDismiss={tutorial.onDismiss}
      onComplete={tutorial.onComplete}
    />}
  </main>;
}
