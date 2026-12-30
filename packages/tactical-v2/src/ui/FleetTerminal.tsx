import { useEdition } from "../edition";
import { DebriefWorkspace } from "./workspaces/DebriefWorkspace";
import { IntelligenceWorkspace } from "./workspaces/IntelligenceWorkspace";
import { useEffect, useState, type ReactNode } from "react";
import { useGameAudio } from "../../../tactical/src/audio/useGameAudio";
import type { MissionDebrief, MissionSession, ThreatStage, Vector2 } from "../../../tactical/src/domain/types";
import type { GameAction } from "../../../tactical/src/game/gameReducer";
import type { SimulationSpeed } from "../../../tactical/src/game/useSimulationSpeed";
import { useI18n } from "../../../tactical/src/i18n/I18n";
import { F35Mark } from "../../../tactical/src/ui/F35Silhouette";
import { TerminalTopbar } from "../../../tactical/src/ui/TerminalTopbar";
import type { FleetModel, MapOverlay } from "../../../tactical/src/ui/mapOverlay";
import type { MapElementSelection } from "../../../tactical/src/ui/mapSelection";
import { MissionWorkspace, type FlightTelemetry } from "./workspaces/MissionWorkspace";

export interface FleetTacticalView {
  mission: MissionSession;
  overlay: MapOverlay;
  controls: ReactNode;
  alarmStage?: ThreatStage;
  debrief?: { record: MissionDebrief; picker: ReactNode; onClose: () => void };
  telemetry?: ReactNode;
  flightTelemetry: FlightTelemetry;
  dispatch: (action: GameAction) => void;
  showBelief?: boolean;
  canUseAiDebug?: boolean;
  toggleBelief?: () => void;
  readOnly?: boolean;
  onClosePreview?: () => void;
  selectAircraft: (id: string) => void;
}

export function FleetTerminal({ chapter, subtitle, seed, onReset, running, simulation, view, network, onTutorial }: {
  chapter: FleetModel;
  subtitle: string;
  seed: string;
  onReset: (seed: string) => void;
  running: boolean;
  simulation: SimulationSpeed;
  view?: FleetTacticalView;
  network: ReactNode;
  onTutorial?: () => void;
}) {
  const { language } = useI18n();
  const { generation } = useEdition();
  const t = (zh: string, en: string) => language === "zh" ? zh : en;
  const [seedInput, setSeedInput] = useState(seed);
  const { volume, setVolume } = useGameAudio(view?.debrief || view?.onClosePreview ? undefined : view?.mission, view?.alarmStage);
  return <main className="app-shell">
    <TerminalTopbar title={chapter + t(" 战术指挥系统", " TACTICAL COMMAND SYSTEM") + (generation === 3 ? " III" : " II")} subtitle={subtitle}
      mark={<F35Mark model={chapter} />}
      seedInput={seedInput} onSeedInput={setSeedInput} volume={volume} onVolume={setVolume}
      disableInitialize={running} onInitialize={() => onReset(seedInput.trim().slice(0, 36))}
      onTutorial={onTutorial} simulation={running ? simulation : undefined}
    />
    {view ? <FleetWorkspace key={view.mission.id + (view.debrief ? "debrief" : "mission")} view={view} /> : network}
  </main>;
}

function FleetWorkspace({ view }: { view: FleetTacticalView }) {
  const { generation } = useEdition();
  const [selectedIndex, onSelect] = useState<number | null>(null);
  const [mapSelection, setMapSelection] = useState<MapElementSelection | null>(null);
  // 二代从地图元素列表切机时，保留刚点选的机号，避免先清掉它的定位框。
  useEffect(() => {
    onSelect(null);
    setMapSelection(previous => {
      if (previous?.kind === "RADAR") return previous;
      return generation === 2 && previous?.kind === "AIRCRAFT" && previous.id === view.overlay.selectedAircraftId
        ? previous : null;
    });
  }, [generation, view.overlay.selectedAircraftId]);
  const selectElement = (selection: MapElementSelection | null) => {
    if (selection?.kind === "AIRCRAFT" && selection.id && selection.id !== view.overlay.selectedAircraftId) {
      onSelect(null);
      view.selectAircraft(selection.id);
    }
    setMapSelection(selection);
  };
  if (view.debrief) return <DebriefWorkspace
    debrief={view.debrief.record} overlay={view.overlay} picker={view.debrief.picker}
    mapSelection={mapSelection} onMapSelectionChange={selectElement} onClose={view.debrief.onClose}
  />;
  if (view.onClosePreview) return <IntelligenceWorkspace
    mission={view.mission} overlay={view.overlay} showBelief={Boolean(view.showBelief)}
    mapSelection={mapSelection} onMapSelectionChange={setMapSelection} onClose={view.onClosePreview}
  />;
  const dispatch = (action: GameAction) => {
    if (view.readOnly && action.type !== "RETURN_CAMPAIGN") return;
    view.dispatch(action);
  };
  return <MissionWorkspace
    mission={view.mission} overlay={view.overlay} chapterControls={view.controls} chapterTelemetry={view.telemetry} flightTelemetry={view.flightTelemetry}
    showBelief={Boolean(view.showBelief)} canUseAiDebug={Boolean(view.canUseAiDebug)} onToggleBelief={() => view.toggleBelief?.()}
    onOpenCampaign={() => view.dispatch({ type: "RETURN_CAMPAIGN" })} onReturnCampaign={() => undefined}
    mapSelection={mapSelection} onMapSelectionChange={selectElement}
    dispatch={dispatch} selectedIndex={selectedIndex} onSelect={onSelect} readOnly={view.readOnly}
  />;
}

export function baseArea(point: Vector2, size = 72) {
  return { x: point.x - size / 2, y: point.y - size / 2, width: size, height: size };
}
