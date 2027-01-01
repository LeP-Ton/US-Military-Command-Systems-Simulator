import { gameConfig } from "../config/gameConfig";
import { createAircraft, restoreAircraft } from "./aircraft";
import type { AircraftModel } from "../config/aircraftProfiles";
import { advanceBattlefield, advanceFlight } from "./battlefield";
import { advanceEngagement, createEngagementState } from "./engagementSystem";
import { appendEvents, createGameEvent, createMission } from "./factories";
import { canStrike } from "./missionRules";
export { editFlightPlan } from "../game/routeCommands";
import type { AircraftState, EngagementState, GameEvent, MissionSession, MissionTarget, RouteState, Vector2, Waypoint } from "./types";

export interface Sortie {
  aircraft: AircraftState;
  route: RouteState;
  engagement: EngagementState;
  attackedTargetIds: string[];
  /** 仅沿用旧版已起飞架次尚未执行的指令，重新出动时清除。 */
  legacyTargetIds?: string[];
  elapsedMs?: number;
}

interface SortieInput {
  id: string;
  sortie: Sortie;
  target?: MissionTarget;
  routeTargets?: readonly MissionTarget[];
}

export interface SortieUpdate extends SortieInput {
  hit: boolean;
  recovered: boolean;
  lost: boolean;
}

export const sectorPoint = (x: number, y: number): Vector2 => ({
  x: x * gameConfig.world.width / 100,
  y: y * gameConfig.world.height / 100,
});

export function createFleetBattlefield(seed: string): MissionSession {
  const field = createMission(seed);
  // 机队反复飞越同一区域；首版按较低扫描强度校准连续出动的容错。
  return { ...field, radarScanRateModifier: 0.7 };
}

export function createFlightPlan(origin: Vector2, objective: Vector2 | undefined, recovery: Vector2): RouteState {
  const start: Waypoint = { id: "insertion", kind: "INSERTION", status: "LOCKED", position: { ...origin } };
  const end: Waypoint = { id: "recovery", kind: "RECOVERY", status: "LOCKED", position: { ...recovery } };
  const waypoints: Waypoint[] = objective
    ? [start, { id: "objective", kind: "NAVIGATION", status: "PENDING", position: { ...objective } }, end]
    : [start, end];
  return { activeWaypointIndex: 1, waypoints };
}

export function createSortie(route: RouteState, model: AircraftModel, position = route.waypoints[0].position): Sortie {
  return {
    aircraft: createAircraft(model, position),
    route,
    engagement: createEngagementState(),
    attackedTargetIds: [],
    elapsedMs: 0,
  };
}

export function restoreSortie(saved: Sortie, model: AircraftModel): Sortie {
  const { fired, ...sortie } = saved as Sortie & { fired?: boolean };
  return {
    ...sortie, aircraft: restoreAircraft(sortie.aircraft, model, Boolean(fired)),
    attackedTargetIds: sortie.attackedTargetIds ?? [],
  };
}

export function updateRecovery(sortie: Sortie, position: Vector2, recall = false): Sortie {
  const lastIndex = sortie.route.waypoints.length - 1;
  if (recall || sortie.route.activeWaypointIndex >= lastIndex) {
    return { ...sortie, route: createFlightPlan(sortie.aircraft.position, undefined, position) };
  }
  return {
    ...sortie,
    route: {
      ...sortie.route,
      waypoints: sortie.route.waypoints.map((waypoint) =>
        waypoint.kind === "RECOVERY" ? { ...waypoint, position } : waypoint,
      ),
    },
  };
}

export function reachedRecovery(route: RouteState) {
  return route.waypoints.at(-1)?.kind === "RECOVERY" && route.activeWaypointIndex === route.waypoints.length;
}

/** 飞机按自己的航线飞行和承受告警，天气、雷达扫描及敌方态势整拍只更新一次。 */
export function stepFleet(field: MissionSession, inputs: readonly SortieInput[], dt: number, model: AircraftModel) {
  const motions = inputs.map((input) => {
    const { aircraft, route } = advanceFlight(input.sortie.aircraft, input.sortie.route, field.weather, dt, model);
    // 按移动后的实际位置判定，航段穿过攻击区而没有在区内设置航点也能命中。
    const { attackedTargetIds, legacyTargetIds } = input.sortie;
    const eligible = (item: MissionTarget) => !attackedTargetIds.includes(item.id)
      && (!legacyTargetIds || legacyTargetIds.includes(item.id)) && canStrike(aircraft, item);
    const target = input.routeTargets ? input.routeTargets.find(eligible) : input.target;
    const hit = input.routeTargets ? Boolean(target) : Boolean(target && eligible(target));
    const elapsedMs = input.sortie.elapsedMs;
    return {
      ...input,
      // 旧版在空存档缺少单机出动时刻，保留未知直到下一轮出动。
      sortie: { ...input.sortie, aircraft, route, elapsedMs: elapsedMs === undefined ? undefined : elapsedMs + dt * 1000 },
      target, hit,
    };
  });
  const battlefield = advanceBattlefield(
    field, motions.map(({ id, sortie }) => ({ aircraft: sortie.aircraft, aircraftId: id, model })),
    motions.filter((motion) => motion.hit).length, dt,
  );
  const events: GameEvent[] = [];
  const event = (type: GameEvent["type"], aircraftId: string, data = {}) => {
    events.push(createGameEvent(battlefield.mission, type, data, aircraftId));
  };
  const sorties = motions.map((motion): SortieUpdate => {
    const { id, sortie, hit, target } = motion;
    const evidence = battlefield.contacts.filter(({ aircraftId }) => aircraftId === id);
    const engagement = advanceEngagement(sortie.engagement, evidence, dt, field.commanderCoordinationModifier);
    const atRecovery = reachedRecovery(sortie.route);
    const exhausted = sortie.aircraft.fuelRemaining <= 0 && !atRecovery;
    if (hit) event("ATTACK", id, { targetId: target?.id });
    if (engagement.state.stage !== sortie.engagement.stage) event("THREAT_STAGE_CHANGED", id, { to: engagement.state.stage });
    if (engagement.missileLaunched) event("MISSILE_LAUNCHED", id);
    if (engagement.missileDefeated) event("MISSILE_DEFEATED", id);
    if (engagement.aircraftHit) event("AIRCRAFT_DESTROYED", id);
    if (exhausted) event("FUEL_EXHAUSTED", id);
    return {
      ...motion, recovered: atRecovery && !engagement.aircraftHit, lost: exhausted || engagement.aircraftHit,
      sortie: {
        ...sortie, engagement: engagement.state,
        ...(hit && target ? {
          aircraft: { ...sortie.aircraft, payloadRemaining: sortie.aircraft.payloadRemaining - 1 },
          attackedTargetIds: [...sortie.attackedTargetIds, target.id],
        } : {}),
      },
    };
  });
  return {
    field: { ...battlefield.mission, events: appendEvents(field, events) },
    sorties,
  };
}

export function legacyPosition(leg: { from: Vector2; to: Vector2; elapsed: number; duration: number }): Vector2 {
  const progress = Math.max(0, Math.min(1, leg.elapsed / Math.max(1, leg.duration)));
  return sectorPoint(leg.from.x + (leg.to.x - leg.from.x) * progress, leg.from.y + (leg.to.y - leg.from.y) * progress);
}
