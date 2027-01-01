import type { RouteState, Vector2, Waypoint } from "../../../tactical/src/domain/types";

// 只由第三代 F-117 的插入命令写入。自动驾驶复制航点和读档后仍能识别原段。
type AssistedPoint = Waypoint & { advisorSource?: string };

function anchor(w: Waypoint) {
  return [w.id, w.position.x, w.position.y];
}

export function proposalId(route: RouteState, after: number, point: Vector2) {
  const w = route.waypoints;
  return JSON.stringify([anchor(w[after]), anchor(w[after + 1]), point.x, point.y]);
}

function source(route: RouteState, index: number) {
  return JSON.stringify(route.waypoints.slice(index - 1, index + 2).map(anchor));
}

export function markInsertion(route: RouteState, index: number): RouteState {
  const waypoints: AssistedPoint[] = route.waypoints.slice();
  waypoints[index] = { ...waypoints[index], advisorSource: source(route, index) };
  return { ...route, waypoints };
}

export function acceptedPoint(route: RouteState, index: number) {
  const waypoint: AssistedPoint | undefined = route.waypoints[index];
  return !!waypoint?.advisorSource && waypoint.advisorSource === source(route, index);
}

// 一次采纳把原段拆成两段，两段都不重复插点。任一端手动变更则重新评估。
export function occupied(route: RouteState, after: number) {
  return acceptedPoint(route, after) || acceptedPoint(route, after + 1);
}
