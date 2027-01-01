import type { ReactNode } from "react";
import { canEditWaypoint, getPlannedRouteDistance, getRemainingRouteDistance } from "../domain/route";
import { simulationToMapPosition } from "../domain/mapCoordinates";
import { distanceBetween, distanceToExtraction } from "../domain/missionRules";
import type { MissionNodeType, MissionSession, MissionStatus, Vector2 } from "../domain/types";
import type { GameAction } from "../game/gameReducer";
import { CollapsibleSection } from "./CollapsibleSection";
import { WeatherForecastPanel } from "./WeatherForecastPanel";
import { useI18n } from "../i18n/I18n";

export function CarrierStatus({ position }: { position: Vector2 }) {
  const { copy, language } = useI18n();
  const { x, y } = simulationToMapPosition(position);
  return <p className="hint">{copy.fleet.base} · {Math.round(x)}, {Math.round(y)}
    {" · "}{language === "zh" ? "自动返舰" : "Auto return"}</p>;
}

export function MissionControlHeader({ missionType, status }: { missionType?: MissionNodeType; status: MissionStatus }) {
  const { copy } = useI18n();
  return <>
    <div className="section-kicker">{copy.control.kicker}</div>
    <h2>{missionType ? copy.enums.missionType[missionType] : copy.control.status[status]}</h2>
    <div className="status-line" role="status">
      <span className={`status-dot status-${status.toLowerCase()}`} aria-hidden="true" />
      {copy.control.statusMessage[status]}
    </div>
  </>;
}

export function ReturnNetworkButton({ running, onReturn }: { running: boolean; onReturn: () => void }) {
  const { copy } = useI18n();
  return <button type="button" className="primary-button return-network-button"
    title={running ? copy.control.returnNetworkHint : undefined} onClick={onReturn}>{copy.control.returnNetwork}</button>;
}

interface MissionControlsProps {
  missionType?: MissionNodeType;
  status: MissionStatus;
  running: boolean;
  onReturn?: () => void;
  onConfirm?: () => void;
  canConfirm: boolean;
  onOpenDebrief?: () => void;
  children?: ReactNode;
}

export function MissionControls({ missionType, status, running, onReturn, onConfirm, canConfirm, onOpenDebrief, children }: MissionControlsProps) {
  const { copy } = useI18n();
  return <section className="panel-section mission-status">
    <MissionControlHeader missionType={missionType} status={status} />
    <div className="button-row">
      {onReturn && <ReturnNetworkButton running={running} onReturn={onReturn} />}
      {onConfirm && <button className="primary-button" type="button" data-tutorial="confirm-route"
        disabled={!canConfirm} onClick={onConfirm}>{copy.control.confirmRoute}</button>}
      {status === "SUCCESS" && onOpenDebrief &&
        <button className="secondary-button" onClick={onOpenDebrief}>{copy.control.debriefMission}</button>}
    </div>
    {children}
  </section>;
}

interface ObjectiveRow {
  id: string;
  title: string;
  position: Vector2;
  remaining: number;
  total: number;
}

export function ObjectivePanel({ mission, targets, lost }: {
  mission: MissionSession; targets?: ObjectiveRow[]; lost?: boolean;
}) {
  const { copy } = useI18n();
  const distance = (position: Vector2) => distanceBetween(mission.aircraft.position, position).toFixed(0) + " u";
  return <section className="panel-section objective-section">
    <div className="section-heading"><span>{copy.control.targetDesignation}</span>
      <span>{targets ? targets.filter((target) => !target.remaining).length + "/" + targets.length : copy.common.targetName}</span>
    </div>
    {targets ? targets.map((target) => <div className="fleet-objective" key={target.id}>
      <strong>{target.id} · {target.title}</strong>
      <span>{target.remaining ? <>{copy.fleet.integrity} {target.remaining}/{target.total} · {distance(target.position)}</> : copy.fleet.destroyed}</span>
    </div>) : <div className={`objective-state ${mission.target.destroyed ? "destroyed" : ""}`}>
      {mission.target.destroyed ? copy.control.targetDestroyed : copy.control.targetValid}
    </div>}
    <div className="objective-meta">
      {targets ? <div><span>{copy.fleet.recoveryDistance}</span><strong>{distance({
        x: mission.extractionArea.x + mission.extractionArea.width / 2, y: mission.extractionArea.y + mission.extractionArea.height / 2,
      })}</strong></div> : <div><span>{mission.target.destroyed ? copy.control.extractionDistance : copy.control.targetDistance}</span>
        <strong>{mission.target.destroyed ? distanceToExtraction(mission.aircraft.position, mission.extractionArea).toFixed(0) + " u" : distance(mission.target.position)}</strong></div>}
      <div><span>{copy.control.weaponStatus}</span><strong>{lost ? "—" : mission.aircraft.payloadRemaining === 0 ? copy.control.weaponReleased : copy.control.weaponReady}</strong></div>
    </div>
  </section>;
}

interface ControlPanelProps {
  mission: MissionSession;
  missionType?: MissionNodeType;
  selectedIndex: number | null;
  onSelect: (index: number | null) => void;
  dispatch: (action: GameAction) => void;
  onOpenCampaign: () => void;
  onReturnCampaign: () => void;
  onOpenDebrief?: () => void;
  chapterControls?: ReactNode;
  readOnly?: boolean;
}

export function ControlPanel({ mission, missionType, selectedIndex, onSelect, dispatch, onOpenCampaign, onReturnCampaign, onOpenDebrief, chapterControls, readOnly = false }: ControlPanelProps) {
  const { copy } = useI18n();
  const editable = !readOnly && (mission.status === "PLANNING" || mission.status === "RUNNING");
  const editMode = mission.status === "RUNNING" ? "RUNNING" : "PLANNING";
  const selectedEditable = editable && selectedIndex !== null && canEditWaypoint(mission.route, selectedIndex, editMode);
  const plannedRouteDistance = getPlannedRouteDistance(mission.route);
  const remainingRouteDistance = getRemainingRouteDistance(mission.route, mission.aircraft.position);

  return (
    <aside className="control-panel">
      {chapterControls ?? <>
        <MissionControls missionType={missionType} status={mission.status} running={mission.status === "RUNNING"}
          onReturn={mission.status === "RUNNING" && readOnly ? undefined : () => {
            if (mission.status === "PLANNING") return onOpenCampaign();
            dispatch({ type: "RETURN_CAMPAIGN" });
            onSelect(null);
            onReturnCampaign();
          }}
          onConfirm={mission.status === "PLANNING" ? () => dispatch({ type: "START" }) : undefined}
          canConfirm={mission.route.waypoints.length >= 2} onOpenDebrief={onOpenDebrief} />
        <ObjectivePanel mission={mission} />
      </>}

      <CollapsibleSection
        className="route-section"
        title={copy.control.waypointSequence}
        meta={formatWaypointCount(mission.route.waypoints.filter((point) => point.kind === "NAVIGATION").length, copy.common.countUnit)}
      >
        <div className="route-distance-summary">
          <div><span>{copy.control.plannedDistance}</span><strong>{plannedRouteDistance.toFixed(0)} u</strong></div>
          <div><span>{copy.control.remainingDistance}</span><strong>{remainingRouteDistance.toFixed(0)} u</strong></div>
        </div>
        <div className="waypoint-list">
          {mission.route.waypoints.map((waypoint, index) => {
            const mapPosition = simulationToMapPosition(waypoint.position);
            return (
              <button
                type="button"
                key={waypoint.id}
                className={`waypoint-row ${index === selectedIndex ? "selected" : ""}`}
                onClick={() => onSelect(index)}
              >
                <span className="waypoint-index">{index === 0 ? "INS" : waypoint.kind === "RECOVERY" ? "RTN" : String(index).padStart(2, "0")}</span>
                <span className="waypoint-coordinate">
                  X {Math.round(mapPosition.x).toString().padStart(4, "0")} / Y {Math.round(mapPosition.y).toString().padStart(4, "0")}
                </span>
                <span className={`waypoint-state state-${waypoint.status.toLowerCase()}`}>
                  {copy.enums.waypointStatus[waypoint.status]}
                </span>
              </button>
            );
          })}
        </div>
        <div className="route-actions">
          <button
            disabled={!selectedEditable || selectedIndex === 1 || (selectedIndex !== null && !canEditWaypoint(mission.route, selectedIndex - 1, editMode))}
            onClick={() => selectedIndex !== null && dispatch({ type: "REORDER_WAYPOINT", fromIndex: selectedIndex, toIndex: selectedIndex - 1 })}
          >
            {copy.control.moveUp}
          </button>
          <button
            disabled={!selectedEditable || selectedIndex === mission.route.waypoints.length - 1 || (selectedIndex !== null && !canEditWaypoint(mission.route, selectedIndex + 1, editMode))}
            onClick={() => selectedIndex !== null && dispatch({ type: "REORDER_WAYPOINT", fromIndex: selectedIndex, toIndex: selectedIndex + 1 })}
          >
            {copy.control.moveDown}
          </button>
          <button
            className="danger-button"
            disabled={!selectedEditable}
            onClick={() => {
              if (selectedIndex !== null) dispatch({ type: "REMOVE_WAYPOINT", index: selectedIndex });
              onSelect(null);
            }}
          >
            {copy.control.remove}
          </button>
        </div>
        {editable && <p className="hint">{copy.control.routeHint}</p>}
      </CollapsibleSection>

      <WeatherForecastPanel mission={mission} defaultExpanded={false} />
    </aside>
  );
}

function formatWaypointCount(value: number, countUnit: string): string {
  return countUnit ? `${value} ${countUnit}` : `${value} NAV`;
}
