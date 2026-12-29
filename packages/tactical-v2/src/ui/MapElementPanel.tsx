import { weatherPhase } from "../domain/weatherPhase";
import { weatherAppearance } from "./weatherLayer";
import { useEdition } from "../edition";
import { landmarks, missionTerrain } from "../domain/terrain";
import type { MissionSession } from "../../../tactical/src/domain/types";
import { useI18n } from "../../../tactical/src/i18n/I18n";
import type { MapOverlay } from "../../../tactical/src/ui/mapOverlay";
import { CollapsibleSection } from "../../../tactical/src/ui/CollapsibleSection";
import { isSameMapSelection, type MapElementSelection } from "../../../tactical/src/ui/mapSelection";

interface MapElementPanelProps {
  mission: MissionSession;
  showBelief: boolean;
  selection: MapElementSelection | null;
  onSelectionChange: (selection: MapElementSelection | null) => void;
  defaultExpandedGroups?: boolean;
  overlay?: MapOverlay;
}

export function MapElementPanel({ mission, showBelief, selection, onSelectionChange, defaultExpandedGroups = false, overlay }: MapElementPanelProps) {
  const { copy, language } = useI18n();
  const field = missionTerrain(mission, overlay?.aircraftLabel, useEdition().satellite?.terrain);
  const peaks = landmarks(field);
  const select = (next: MapElementSelection) => {
    onSelectionChange(isSameMapSelection(selection, next) ? null : next);
  };
  const buttonClass = (next: MapElementSelection) =>
    `map-element-row ${isSameMapSelection(selection, next) ? "selected" : ""}`;
  const radarItems = showBelief
    ? mission.radars.map((radar) => ({
      id: radar.id,
      title: `${radar.id} · ${copy.enums.radarType[radar.type]}`,
      detail: `${copy.mapElements.realPosition} · ${copy.mapElements.range} ${radar.range.toFixed(0)} u · ${copy.enums.operatorMode[radar.operator.mode]}`,
    }))
    : mission.radarIntel
      .filter((report) => report.estimatedPosition)
      .map((report) => {
        const identificationMark = report.level === "CONFIRMED" && report.positionErrorRadius === 0 ? "" : "?";
        return {
          id: report.radarId,
          title: `${report.radarId}${identificationMark} · ${copy.enums.radarType[report.radarType]}`,
          detail: report.positionErrorRadius === 0
            ? `${copy.enums.radarIntelLevel[report.level]} · ${copy.mapElements.verified}`
            : `${copy.enums.radarIntelLevel[report.level]} · ${copy.mapElements.positionError} ±${report.positionErrorRadius.toFixed(0)} u`,
        };
      });

  return (
    <CollapsibleSection className="map-elements-section" title={copy.mapElements.title} meta={field.regionName?.[language === "zh" ? 0 : 1]}>
      <CollapsibleSection className="map-element-group" title={copy.mapElements.missionElements} meta={overlay ? overlay.aircraft.length + overlay.targets.length + overlay.bases.length : "3"} defaultExpanded={defaultExpandedGroups}>
        <div className="map-element-list">
          {overlay ? <>
            {overlay.aircraft.map(({ id }) => <button key={id} className={buttonClass({ kind: "AIRCRAFT", id })} onClick={() => select({ kind: "AIRCRAFT", id })}>
              <strong>{id}</strong><span>{copy.mapElements.aircraftDetail}</span>
            </button>)}
            {overlay.targets.map(({ id, label, attackRadius }) => <button key={id} className={buttonClass({ kind: "TARGET", id })} onClick={() => select({ kind: "TARGET", id })}>
              <strong>{label}</strong><span>{copy.mapElements.targetDetail} {attackRadius} u</span>
            </button>)}
            {overlay.bases.map(({ id, label }) => <button key={id} className={buttonClass({ kind: "BASE", id })} onClick={() => select({ kind: "BASE", id })}>
              <strong>{label}</strong>{label !== overlay.baseLabel && <span>{overlay.baseLabel}</span>}
            </button>)}
          </> : <>
          <button className={buttonClass({ kind: "AIRCRAFT" })} onClick={() => select({ kind: "AIRCRAFT" })}>
            <strong>F-117</strong><span>{copy.mapElements.aircraftDetail}</span>
          </button>
          <button className={buttonClass({ kind: "TARGET" })} onClick={() => select({ kind: "TARGET" })}>
            <strong>{copy.common.targetName}</strong><span>{copy.mapElements.targetDetail} {mission.target.attackRadius} u</span>
          </button>
          <button className={buttonClass({ kind: "EXTRACTION" })} onClick={() => select({ kind: "EXTRACTION" })}>
            <strong>{copy.mapElements.extraction}</strong><span>{copy.mapElements.extractionDetail}</span>
          </button>
          </>}
        </div>
      </CollapsibleSection>

      <CollapsibleSection className="map-element-group" title={copy.mapElements.route} meta={mission.route.waypoints.filter((point) => point.kind === "NAVIGATION").length} defaultExpanded={defaultExpandedGroups}>
        <div className="map-element-list">
          {mission.route.waypoints.map((waypoint, index) => (
            <button key={waypoint.id} className={buttonClass({ kind: "WAYPOINT", id: waypoint.id })} onClick={() => select({ kind: "WAYPOINT", id: waypoint.id })}>
              <strong>{index === 0 ? "INS" : waypoint.kind === "RECOVERY" ? "RTN" : `WP-${String(index).padStart(2, "0")}`} · {copy.mapElements.waypoint}</strong>
              <span>{copy.enums.waypointStatus[waypoint.status]} · {waypoint.kind === "RECOVERY" ? overlay?.baseLabel ?? copy.fleet.base : copy.mapElements.navigationPoint}</span>
            </button>
          ))}
        </div>
      </CollapsibleSection>

      <CollapsibleSection className="map-element-group" title={copy.mapElements.environment} meta={peaks.length + mission.weather.length} defaultExpanded={defaultExpandedGroups}>
        <div className="map-element-list">
          {peaks.map(({ id, x, y }) => (
            <button key={id} className={buttonClass({ kind: "TERRAIN", id })} onClick={() => select({ kind: "TERRAIN", id })}>
              <strong>{id} · {language === "zh" ? "高地" : "High ground"}</strong>
              <span>X {x} / Y {1000 - y}</span>
            </button>
          ))}
          {mission.weather.map(weather => {
            const phase = weatherPhase(weather, mission.elapsedMs);
            const { ink, name } = weatherAppearance(phase, copy.enums.weatherKind);
            return (
              <button key={weather.id} className={buttonClass({ kind: "WEATHER", id: weather.id })} onClick={() => select({ kind: "WEATHER", id: weather.id })}>
                <strong style={{ color: ink }}>{weather.id} · {name}</strong>
                <span>{copy.mapElements.signalAttenuation} {((1 - phase.detection) * 100).toFixed(0)}% · {copy.mapElements.dynamicWeatherCell}</span>
              </button>
            );
          })}
        </div>
      </CollapsibleSection>

      <CollapsibleSection className="map-element-group" title={copy.mapElements.radar} meta={radarItems.length} defaultExpanded={defaultExpandedGroups}>
        <div className="map-element-list">
          {radarItems.map((radar) => (
            <button key={radar.id} className={buttonClass({ kind: "RADAR", id: radar.id })} onClick={() => select({ kind: "RADAR", id: radar.id })}>
              <strong>{radar.title}</strong><span>{radar.detail}</span>
            </button>
          ))}
        </div>
      </CollapsibleSection>
    </CollapsibleSection>
  );
}
