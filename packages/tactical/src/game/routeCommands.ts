import { appendEvents, createGameEvent } from "../domain/factories";
import { addWaypoint, clampToWorld, moveWaypoint, removeWaypoint, reorderWaypoint } from "../domain/route";
import type { MissionSession, RouteState } from "../domain/types";
import type { GameAction } from "./gameReducer";

export function editFlightPlan(route: RouteState, action: GameAction, running: boolean): RouteState {
  const mode = running ? "RUNNING" : "PLANNING";
  switch (action.type) {
    case "ADD_WAYPOINT": {
      if (running && route.waypoints.at(-1)?.kind === "RECOVERY"
        && route.activeWaypointIndex >= route.waypoints.length - 1) return route;
      let id = route.waypoints.length;
      while (route.waypoints.some((point) => point.id === "nav-" + id)) id += 1;
      return addWaypoint(route, {
        id: "nav-" + id, kind: "NAVIGATION", status: "PENDING", position: clampToWorld(action.position),
      });
    }
    case "MOVE_WAYPOINT": return moveWaypoint(route, action.index, action.position, mode);
    case "REMOVE_WAYPOINT": return removeWaypoint(route, action.index, mode);
    case "REORDER_WAYPOINT": return reorderWaypoint(route, action.fromIndex, action.toIndex, mode);
    default: return route;
  }
}

// 机群只共享战场事件，不能把某一架飞机的航线写到其他飞机上。
export function routeEditEvents(field: MissionSession, route: RouteState, action: GameAction, source?: string) {
  switch (action.type) {
    case "ADD_WAYPOINT": {
      const waypoint = route.waypoints.at(route.waypoints.at(-1)?.kind === "RECOVERY" ? -2 : -1);
      return appendEvents(field, [createGameEvent(field, "WAYPOINT_ADDED", { waypointId: waypoint?.id }, source)]);
    }
    case "MOVE_WAYPOINT":
      return appendEvents(field, [createGameEvent(field, "WAYPOINT_MOVED", { index: action.index }, source)]);
    case "REMOVE_WAYPOINT":
      return appendEvents(field, [createGameEvent(field, "WAYPOINT_REMOVED", { index: action.index }, source)]);
    case "REORDER_WAYPOINT":
      return appendEvents(field, [createGameEvent(field, "WAYPOINT_REORDERED", {
        fromIndex: action.fromIndex, toIndex: action.toIndex,
      }, source)]);
    default: return field.events;
  }
}
