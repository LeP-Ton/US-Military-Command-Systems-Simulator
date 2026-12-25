import type { MissionSession } from "../../../../tactical/src/domain/types";
import type { MapOverlay } from "../../../../tactical/src/ui/mapOverlay";
import type { MapElementSelection } from "../../../../tactical/src/ui/mapSelection";
import { MapElementPanel } from "../MapElementPanel";
import { TacticalMapStage } from "../TacticalMapStage";
import { TacticalWorkspace } from "../../../../tactical/src/ui/TacticalWorkspace";
import { WeatherForecastPanel } from "../../../../tactical/src/ui/WeatherForecastPanel";
import { useI18n } from "../../../../tactical/src/i18n/I18n";

interface IntelligenceWorkspaceProps {
  mission: MissionSession;
  overlay?: MapOverlay;
  showBelief: boolean;
  mapSelection: MapElementSelection | null;
  onMapSelectionChange: (selection: MapElementSelection | null) => void;
  onClose: () => void;
}

export function IntelligenceWorkspace({ mission, overlay, showBelief, mapSelection, onMapSelectionChange, onClose }: IntelligenceWorkspaceProps) {
  const { copy } = useI18n();
  return <TacticalWorkspace
    className="intelligence-workspace"
    leftPanel={<aside className="control-panel">
      <section className="panel-section">
        <div className="section-kicker">{copy.intelligence.kicker}</div>
        <h2>{copy.intelligence.title}</h2>
        <p className="hint">{copy.intelligence.hint}</p>
        <button className="primary-button return-network-button" onClick={onClose}>{copy.control.returnNetwork}</button>
      </section>
      <WeatherForecastPanel mission={mission} />
    </aside>}
    mapStage={<TacticalMapStage
      variant="INTELLIGENCE"
      overlay={overlay}
      mission={mission}
      showBelief={showBelief}
      selectedIndex={null}
      onSelect={() => undefined}
      dispatch={() => undefined}
      mapSelection={mapSelection} onMapSelectionChange={onMapSelectionChange}
      readOnly
      statusText={copy.intelligence.status}
    />}
    rightPanel={<aside className="telemetry-panel">
      <MapElementPanel mission={mission} overlay={overlay} showBelief={showBelief} selection={mapSelection} onSelectionChange={onMapSelectionChange} defaultExpandedGroups />
    </aside>}
  />;
}
