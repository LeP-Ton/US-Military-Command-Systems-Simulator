import type { Caption } from "@usaf/sim-core";
import { buildNetwork, gameConfig, stepFleet } from "@usaf/tactical";
import type {
  AircraftState, MissionNodeType, MissionSession, MissionTarget, NetworkProgress, RouteState, Sortie, Stages, Vector2,
} from "@usaf/tactical";

export type FlightPhase = "ready" | "outbound" | "returning" | "waiting" | "servicing" | "lost";

export interface FleetFrame<Flight = unknown, Id extends string = string> {
  id: Id;
  phase: FlightPhase;
  flight?: Flight;
  parked?: AircraftState;
  lastRoute?: RouteState;
  sorties: number;
  remaining: number;
  queuedAt: number;
}

export function readyFrame<Id extends string>(id: Id) {
  return { id, phase: "ready" as const, sorties: 0, remaining: 0, queuedAt: 0 };
}

export function depart<F extends FleetFrame>(frame: F, flight: NonNullable<F["flight"]>, transfer = false): F {
  return { ...frame, phase: transfer ? "returning" : "outbound", parked: undefined, flight, sorties: frame.sorties + 1 };
}

// 召回只改写尚在出动的航班，已返航的飞机保留当前航线。
export function recallFleet<F extends FleetFrame>(
  frames: readonly F[], redirect: (frame: F, flight: NonNullable<F["flight"]>) => F,
): F[] {
  return frames.map((frame) => frame.phase === "outbound" && frame.flight
    ? redirect({ ...frame, phase: "returning" }, frame.flight)
    : frame);
}

export function fleetMissionSucceeded(frames: readonly FleetFrame[], allCleared: boolean, recoveries: number) {
  return allCleared && recoveries > 0 && frames.some((frame) => frame.phase !== "lost");
}

export function fleetNetwork<Id extends string>(
  stages: Stages<Id>, progress: NetworkProgress<Id>, prefix: string, classify: (id: Id) => MissionNodeType,
) {
  const network = buildNetwork(stages, progress);
  return {
    ...network,
    nodes: network.nodes.map((node, index) => ({
      ...node, type: classify(node.id), code: prefix + "-" + String(index + 1).padStart(2, "0"),
    })),
  };
}

export function fleetTargets<T extends { id: string; point: Vector2 }>(
  objectives: readonly T[], health: (objective: T) => number,
) {
  return objectives.map((spec) => ({
    ...spec, position: spec.point, attackRadius: gameConfig.mission.attackRadius, destroyed: health(spec) <= 0,
  }));
}

// 各篇章在存档中保留原来的航班结构。适配器只负责读写出动信息和处理落地后的本地规则。
interface FleetStep<F extends FleetFrame> {
  field: MissionSession;
  frames: readonly F[];
  targets: readonly MissionTarget[];
  integrity: Readonly<Record<string, number>>;
  tick: number;
  dt: number;
  assignment: (frame: F) => { sortie: Sortie; objective?: string } | undefined;
  updateFlight: (frame: F, sortie: Sortie) => F;
  land: (frame: F, landed: F, sortie: Sortie, missed: boolean) => F;
  servicePaused?: (frame: F) => boolean;
}

export function advanceFleet<F extends FleetFrame>(step: FleetStep<F>) {
  const { field, frames, targets, dt, tick } = step;
  const inputs = frames.flatMap((frame) => {
    const flight = step.assignment(frame);
    if (!flight) return [];
    return [{ id: frame.id, sortie: flight.sortie, target: targets.find((item) => item.id === flight.objective) }];
  });
  const battle = stepFleet(field, inputs, dt);
  const integrity = { ...step.integrity };
  const log: Caption[] = [];
  const landings: F[] = [];
  const updated = frames.map((frame): F => {
    if (frame.phase === "servicing" && !step.servicePaused?.(frame)) {
      const remaining = Math.max(0, frame.remaining - dt);
      return { ...frame, remaining, phase: remaining ? "servicing" : "ready", parked: remaining ? frame.parked : undefined };
    }
    const update = battle.sorties.find((item) => item.id === frame.id);
    if (!update) return frame;
    const { id, hit, target, sortie } = update;
    if (hit && target && integrity[target.id] > 0) {
      const left = --integrity[target.id];
      log.push([target.id + " 剩余耐久 " + left, target.id + " integrity " + left]);
    }
    if (!update.lost && !update.recovered) {
      return step.updateFlight(sortie.fired ? { ...frame, phase: "returning" } : frame, sortie);
    }
    const parked = { ...frame, flight: undefined, parked: sortie.aircraft, lastRoute: sortie.route };
    if (update.lost) {
      log.push([id + " 损失", id + " lost"]);
      return { ...parked, phase: "lost" };
    }
    const missed = Boolean(target && integrity[target.id] > 0 && !sortie.fired);
    const landed = step.land(frame, { ...parked, phase: "waiting", queuedAt: tick }, sortie, missed);
    // 改降时仍在飞行，不能计为已回收。
    if (landed.phase === "waiting") landings.push(landed);
    return landed;
  });
  return { frames: updated, field: battle.field, integrity, landings, log };
}

// 调用方提供本站可用物资和整备位，队列只按入队时间分配。未提供库存时视为不限量。
export function scheduleService<F extends FleetFrame>(
  frames: readonly F[], bays: number, duration: number, atSite: (frame: F) => boolean = () => true, stock = Infinity,
) {
  const local = frames.filter(atSite);
  const free = bays - local.filter((frame) => frame.phase === "servicing").length;
  const waiting = local.filter((frame) => frame.phase === "waiting").sort((a, b) => a.queuedAt - b.queuedAt);
  const admitted = new Set(waiting.slice(0, Math.max(0, Math.min(free, stock))));
  return {
    count: admitted.size,
    frames: frames.map((frame): F => admitted.has(frame) ? { ...frame, phase: "servicing", remaining: duration } : frame),
  };
}
