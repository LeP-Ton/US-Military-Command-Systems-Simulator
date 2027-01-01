import { createFlightPlan, createSortie, type RouteState, type Sortie, type Vector2 } from "@usaf/tactical";
import { depart, type FleetFrame } from "./management";

export interface FlightFrame<Id extends string> extends FleetFrame<Sortie, Id> {
  plannedRoute?: RouteState;
}

export function launchPlanned<Id extends string>(frames: FlightFrame<Id>[], ready: FlightFrame<Id>[], carrier: boolean) {
  return frames.map(frame => ready.includes(frame) && frame.plannedRoute
    ? { ...depart(frame, createSortie(frame.plannedRoute, carrier ? "F-35B" : "F-35A")), plannedRoute: undefined }
    : frame);
}

export function draftFromRoute(route: RouteState, origin: Vector2) {
  const draft = createFlightPlan(origin, undefined, origin);
  // 旧存档自动创建的目标点仅对当时的在空架次有效，不能在回收时变成玩家指令。
  const navigation = route.waypoints.filter((point) =>
    point.kind === "NAVIGATION" && point.id !== "objective" && point.id !== "secondary")
    .map((point) => ({ ...point, position: { ...point.position }, status: "PENDING" as const }));
  draft.waypoints.splice(1, 0, ...navigation);
  return draft;
}

// 回收时保留上次实际航线，下一次出动使用当前平台重新锚定的草稿。
export function recoverFrame<Id extends string>(frame: FlightFrame<Id>, sortie: Sortie, origin: Vector2): FlightFrame<Id> {
  return { ...frame, flight: undefined, parked: sortie.aircraft, lastRoute: sortie.route,
    phase: "ready", plannedRoute: draftFromRoute(sortie.route, origin) };
}
