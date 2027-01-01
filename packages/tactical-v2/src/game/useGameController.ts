import { markInsertion, occupied } from "./advisorLeg";
import { useReducer } from "react";
import { createRun, gameReducer, type GameAction } from "./gameReducer";
import { loadRunProgress, saveRunProgress } from "./gamePersistence";
import { useCampaignSave, useMissionClock } from "../../../tactical/src/game/useMissionClock";
import { getRemainingRouteDistance } from "../../../tactical/src/domain/route";
import { gameConfig } from "../../../tactical/src/config/gameConfig";
import type { MissionSession, RunState, Vector2 } from "../../../tactical/src/domain/types";

export type FlightCommand = GameAction | { type: "INSERT_AFTER_ACTIVE"; expected: MissionSession; position: Vector2; after?: number };

// 采纳时作为同一条命令提交，防止两次编辑之间飞越航点，或将过期建议追加到航线末尾。
export function flightCommand(state: RunState, action: FlightCommand, generation: 2 | 3): RunState {
  if (action.type !== "INSERT_AFTER_ACTIVE") return gameReducer(state, action);
  if (generation !== 3) return state;
  const mission = state.currentMission;
  const { expected } = action;
  if (!mission || (mission.status !== "RUNNING" && mission.status !== "PLANNING") || expected.status !== mission.status ||
    mission.seed !== expected.seed || mission.engagement.stage !== expected.engagement.stage ||
    mission.target.destroyed !== expected.target.destroyed ||
    Math.floor(mission.elapsedMs / 5000) !== Math.floor(expected.elapsedMs / 5000)) return state;
  const { activeWaypointIndex, waypoints } = mission.route;
  const after = action.after ?? activeWaypointIndex;
  // 预览不能直接提交。规划从起点开始，起飞后只接受紧接锁定航点的一段。
  if (after !== (mission.status === "PLANNING" ? 0 : activeWaypointIndex) || occupied(mission.route, after)) return state;
  const toIndex = after + 1;
  // 飞行每拍会复制航点对象，但不改写坐标对象。允许命令队列中正常飞行的几拍。
  const before = expected.route;
  if (waypoints[toIndex]?.kind !== "NAVIGATION" || activeWaypointIndex !== before.activeWaypointIndex ||
    waypoints.length !== before.waypoints.length || waypoints.some((p, i) => p.position !== before.waypoints[i].position)) return state;
  const { x, y } = action.position;
  const { width, height } = gameConfig.world;
  if (!(x >= 0 && x <= width && y >= 0 && y <= height)) return state;
  const a = waypoints[after].position, b = waypoints[toIndex].position;
  const extra = Math.hypot(x - a.x, y - a.y) + Math.hypot(x - b.x, y - b.y) - Math.hypot(a.x - b.x, a.y - b.y);
  if (getRemainingRouteDistance(mission.route, mission.aircraft.position) + extra + 10 > mission.aircraft.fuelRemaining) return state;
  const next = gameReducer(state, { type: "ADD_WAYPOINT", position: action.position });
  const updated = gameReducer(next, { type: "REORDER_WAYPOINT", fromIndex: waypoints.length, toIndex });
  const result = updated.currentMission;
  if (!result || result.route.waypoints.length !== waypoints.length + 1) return state;
  return { ...updated, currentMission: { ...result, route: markInsertion(result.route, toIndex) } };
}

export function useGameController(generation: 2 | 3 = 2) {
  const [state, dispatch] = useReducer(
    (run: RunState, command: FlightCommand) => flightCommand(run, command, generation),
    undefined, () => loadRunProgress(generation) ?? createRun(),
  );
  useCampaignSave(state, value => saveRunProgress(value, generation));
  const simulation = useMissionClock(state.currentMission?.status === "RUNNING", (deltaSeconds, steps) => {
    for (let i = 0; i < steps; i++) dispatch({ type: "TICK", deltaSeconds });
  });
  return { state, dispatch, simulation };
}
