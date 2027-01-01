import { visibleSites } from "../domain/shadow";
import { useEdition } from "../edition";
import { useCallback, useEffect, useState, type ReactNode } from "react";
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
  compactNotice?: ReactNode;
  drawPreview?: (ctx: CanvasRenderingContext2D, scale: number) => void;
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

// 手机从任务列表底部进入地图时，不能带入上一屏的滚动位置。
// 使用稳定的挂载回调，飞行刷新或切换图层时不打断用户滚动。
function showCompactMap(stage: HTMLElement | null) {
  const shell = stage?.closest<HTMLElement>("[data-compact] .app-shell");
  if (stage && shell) {
    shell.scrollTop = 0;
    if (stage.getBoundingClientRect().bottom > shell.getBoundingClientRect().bottom) {
      stage.scrollIntoView({ block: "start" });
    }
  }
}

export function TacticalMapStage({
  variant,
  drawPreview,
  compactNotice,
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
  const { satellite } = useEdition();
  const [contoursActive, setContoursActive] = useState(false);
  const [followedId, setFollowedId] = useState<string>();
  const stopFollowing = useCallback(() => setFollowedId(undefined), []);
  const trackable = variant === "MISSION" && mission.status === "RUNNING"
    && (!mapSelection || mapSelection.kind === "AIRCRAFT") ? overlay?.selectedAircraftId ?? "F-117" : undefined;
  const following = !!trackable && followedId === trackable;
  useEffect(stopFollowing, [trackable, mission.seed, stopFollowing]);
  const sites = visibleSites(mission, showBelief);
  const selected = mapSelection?.kind === "RADAR" ? sites.find(site => site.id === mapSelection.id) : undefined;
  const zh = language === "zh";
  const layer = zh ? "遮蔽研判" : "Radar shadow";
  const resolvedStatus = statusText ?? (showBelief ? copy.stage.enemyInternal : copy.stage.limitedPlanning);
  const aircraftLabel = overlay?.aircraftLabel ?? (variant === "DEBRIEF" ? copy.stage.aircraftFinalPosition : "F-117");
  const radarLabel = showBelief
    ? copy.stage.realRadarContact
    : variant === "DEBRIEF" ? copy.stage.missionRadarIntel : copy.stage.radarIntelError;

  return <section ref={showCompactMap} className={`map-stage zoomable-stage ${satellite ? "satellite-stage" : "contour-stage"}`} data-tutorial="tactical-map">
    <div className="map-label"><span>{copy.stage.title[variant]}</span><span>{resolvedStatus}</span></div>
    {compactNotice}
    {toolbar}
    <div className="shadow-picker">
      {satellite && <div className="base-layers" role="group" aria-label={zh ? "底图" : "Base map"}>
        <button aria-pressed={!contoursActive} onClick={() => setContoursActive(false)}>{zh ? "卫星" : "Satellite"}</button>
        <button aria-pressed={contoursActive} onClick={() => setContoursActive(true)}>{zh ? "等高线" : "Contours"}</button>
      </div>}
      <label>{layer}
        <select aria-label={layer} value={selected?.id ?? ""} onChange={event =>
          onMapSelectionChange(event.target.value ? { kind: "RADAR", id: event.target.value } : null)}>
          <option value="">{zh ? "选择雷达" : "Select site"}</option>
          {sites.map(site => <option key={site.id} value={site.id}>{site.id}{site.radius ? " ?" : ""}</option>)}
        </select>
      </label>
      {trackable && <button className="follow-aircraft" aria-pressed={following} onClick={() => setFollowedId(following ? undefined : trackable)}>
        {zh ? "跟随" : "Follow"} {trackable}
      </button>}
      {selected && <div className="shadow-key" role="status">
        {!selected.range ? (zh ? "覆盖范围未知" : "Range unknown") : <>
          <span>{zh ? "遮蔽" : "Masked"}</span>
          {selected.radius > 0 && <span>{zh ? "不确定" : "Uncertain"}</span>}
        </>}
      </div>}
    </div>
    <TacticalMap
      key={mission.seed}
      layer={satellite}
      drawPreview={drawPreview}
      follow={following ? { position: mission.aircraft.position, stop: stopFollowing } : undefined}
      contoursActive={contoursActive}
      onMapSelectionChange={onMapSelectionChange}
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
      {satellite && <span><i className="legend-target" />{copy.canvas.target}</span>}
      <span><i className="legend-extraction" />{overlay?.baseLabel ?? copy.stage.extraction}</span>
      <span><i className="legend-radar" />{radarLabel}</span>
    </div>
  </section>;
}
