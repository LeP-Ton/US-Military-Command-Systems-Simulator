import { aircraftProfiles } from "../../../../tactical/src/config/aircraftProfiles";
import type { MapOverlay } from "../../../../tactical/src/ui/mapOverlay";
import { useState, type ReactNode } from "react";
import type { MissionDebrief } from "../../../../tactical/src/domain/types";
import { CollapsibleSection } from "../../../../tactical/src/ui/CollapsibleSection";
import { EnemyStateSummary, RadarOperatorList } from "../../../../tactical/src/ui/EnemySystemPanels";
import { MapElementPanel } from "../MapElementPanel";
import type { MapElementSelection } from "../../../../tactical/src/ui/mapSelection";
import { TacticalMapStage } from "../TacticalMapStage";
import { TacticalWorkspace } from "../../../../tactical/src/ui/TacticalWorkspace";
import { useI18n } from "../../../../tactical/src/i18n/I18n";
import { simulationToMapPosition } from "../../../../tactical/src/domain/mapCoordinates";

interface DebriefWorkspaceProps {
  debrief: MissionDebrief;
  picker?: ReactNode;
  overlay?: MapOverlay;
  mapSelection: MapElementSelection | null;
  onMapSelectionChange: (selection: MapElementSelection | null) => void;
  onClose: () => void;
}

/** 历史复盘只读取冻结快照；全景切换不会接触或修改当前任务状态。 */
export function DebriefWorkspace({ debrief, picker, overlay, mapSelection, onMapSelectionChange, onClose }: DebriefWorkspaceProps) {
  const { copy } = useI18n();
  const [panoramic, setPanoramic] = useState(false);
  const mission = debrief.mission;
  const finalMapPosition = simulationToMapPosition(mission.aircraft.position);
  return <TacticalWorkspace
    className="intelligence-workspace"
    leftPanel={<aside className="control-panel">
      <section className="panel-section">
        <div className="section-kicker">{copy.debrief.kicker}</div>
        <h2>{copy.debrief.title}</h2>
        <p className="hint">{overlay ? copy.fleet.snapshot : copy.debrief.snapshot} // {debrief.nodeId}</p>
        {picker}
        <dl className="telemetry-grid">
          <div><dt>{copy.debrief.missionTime}</dt><dd>{(mission.elapsedMs / 1000).toFixed(1)} {copy.common.secondsUnit}</dd></div>
          <div><dt>{copy.debrief.finalCoordinates}</dt><dd>{finalMapPosition.x.toFixed(1)}, {finalMapPosition.y.toFixed(1)}</dd></div>
          <div><dt>{copy.debrief.remainingFuel}</dt><dd>{mission.aircraft.fuelRemaining.toFixed(0)} u</dd></div>
          <div><dt>{copy.mission.payload}</dt><dd>{mission.aircraft.payloadRemaining} / {aircraftProfiles[overlay?.aircraftLabel ?? "F-117"].maxPayload}</dd></div>
          <div><dt>{copy.debrief.intelAccess}</dt><dd>{debrief.intelAccessTier}/2</dd></div>
        </dl>
        <div className="button-row">
          <button className="secondary-button" onClick={() => setPanoramic((value) => !value)}>{panoramic ? copy.debrief.missionView : copy.debrief.panoramicView}</button>
          <button className="primary-button return-network-button" onClick={onClose}>{copy.control.returnNetwork}</button>
        </div>
      </section>
    </aside>}
    mapStage={<TacticalMapStage
      variant="DEBRIEF"
      overlay={overlay}
      mission={mission}
      showBelief={panoramic}
      selectedIndex={null}
      onSelect={() => undefined}
      dispatch={() => undefined}
      mapSelection={mapSelection} onMapSelectionChange={onMapSelectionChange}
      readOnly
      statusText={panoramic ? copy.debrief.panoramicViewStatus : copy.debrief.missionViewStatus}
    />}
    rightPanel={<aside className="telemetry-panel">
      <MapElementPanel overlay={overlay} mission={mission} showBelief={panoramic} selection={mapSelection} onSelectionChange={onMapSelectionChange} defaultExpandedGroups />
      {panoramic && <CollapsibleSection className="debug-group" title={copy.debrief.enemySystemAnalysis} meta={copy.debrief.frozen}>
        <EnemyStateSummary mission={mission} density="compact" />
        <RadarOperatorList mission={mission} />
      </CollapsibleSection>}
    </aside>}
  />;
}
