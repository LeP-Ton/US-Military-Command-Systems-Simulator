import { visibleSites } from "../domain/shadow";
import type { ReactNode } from "react";
import type { MissionSession } from "../../../tactical/src/domain/types";
import type { GameAction } from "../game/gameReducer";
import { F35Legend } from "../../../tactical/src/ui/F35Silhouette";
import { TacticalMap } from "./TacticalMap";
import type { MapOverlay } from "../../../tactical/src/ui/mapOverlay";
import type { MapElementSelection } from "../../../tactical/src/ui/mapSelection";
import { useI18n } from "../../../tactical/src/i18n/I18n";

export type TacticalMapVariant = "MISSION" | "INTELLIGENCE" | "DEBRIEF";

interface TacticalMapStageProps {
  variant: TacticalMapVariant;
  mission: MissionSession;
  showBelief: boolean;
  selectedIndex: number | null;
  onSelect: (index: number | null) => void;
  dispatch: (action: GameAction) => void;
  mapSelection: MapElementSelection | null;
  onMapSelectionChange: (selection: MapElementSelection | null) => void;
  readOnly?: boolean;
  toolbar?: ReactNode;
  statusText?: string;
  overlay?: MapOverlay;
}

export function TacticalMapStage({
  variant,
  mission,
  showBelief,
  selectedIndex,
  onSelect,
  dispatch,
  mapSelection,
  onMapSelectionChange,
  readOnly = false,
  toolbar,
  statusText,
  overlay,
}: TacticalMapStageProps) {
  const { copy, language } = useI18n();
  const sites = visibleSites(mission, showBelief);
  const selected = mapSelection?.kind === "RADAR" ? sites.find(site => site.id === mapSelection.id) : undefined;
  const zh = language === "zh";
  const layer = zh ? "遮蔽研判" : "Radar shadow";
  const resolvedStatus = statusText ?? (showBelief ? copy.stage.enemyInternal : copy.stage.limitedPlanning);
  const aircraftLabel = overlay?.aircraftLabel ?? (variant === "DEBRIEF" ? copy.stage.aircraftFinalPosition : "F-117");
  const radarLabel = showBelief
    ? copy.stage.realRadarContact
    : variant === "DEBRIEF" ? copy.stage.missionRadarIntel : copy.stage.radarIntelError;

  return <section className="map-stage" data-tutorial="tactical-map">
    <div className="map-label"><span>{copy.stage.title[variant]}</span><span>{resolvedStatus}</span></div>
    {toolbar}
    <div className="shadow-picker">
      <label>{layer}
        <select aria-label={layer} value={selected?.id ?? ""} onChange={event =>
          onMapSelectionChange(event.target.value ? { kind: "RADAR", id: event.target.value } : null)}>
          <option value="">{zh ? "选择雷达" : "Select site"}</option>
          {sites.map(site => <option key={site.id} value={site.id}>{site.id}{site.radius ? " ?" : ""}</option>)}
        </select>
      </label>
      {selected && <div className="shadow-key" role="status">
        {!selected.range ? (zh ? "覆盖范围未知" : "Range unknown") : <>
          <span>{zh ? "遮蔽" : "Masked"}</span>
          {selected.radius > 0 && <span>{zh ? "不确定" : "Uncertain"}</span>}
        </>}
      </div>}
    </div>
    <TacticalMap
      mission={mission}
      showBelief={showBelief}
      selectedIndex={selectedIndex}
      onSelect={onSelect}
      dispatch={dispatch}
      mapSelection={mapSelection}
      readOnly={readOnly}
      overlay={overlay}
    />
    <div className="map-legend">
      <span>{overlay ? <F35Legend /> : <i className="legend-aircraft" />}{aircraftLabel}</span>
      {variant === "MISSION" && <span><i className="legend-waypoint" />{copy.stage.waypoint}</span>}
      <span><i className="legend-extraction" />{overlay?.baseLabel ?? copy.stage.extraction}</span>
      <span><i className="legend-radar" />{radarLabel}</span>
    </div>
  </section>;
}
