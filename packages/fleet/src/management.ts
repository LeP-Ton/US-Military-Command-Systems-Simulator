import type { Caption } from "@usaf/sim-core";
import { buildNetwork, gameConfig, stepFleet } from "@usaf/tactical";
import type {
  AircraftModel, AircraftState, MissionNodeType, MissionSession, MissionTarget, NetworkProgress, RouteState, Sortie, Stages, Vector2,
} from "@usaf/tactical";

export type SortiePhase = "ready" | "outbound" | "returning" | "lost";
export type FlightPhase = SortiePhase | "waiting" | "servicing";

export interface FleetFrame<Flight = unknown, Id extends string = string> {
  id: Id;
  phase: FlightPhase;
  flight?: Flight;
  parked?: AircraftState;
  lastRoute?: RouteState;
  sorties: number;
}

export interface ServiceFrame<Flight = unknown> extends FleetFrame<Flight> {
  remaining: number;
  queuedAt: number;
}

export function readyFrame<Id extends string>(id: Id) {
  return { id, phase: "ready" as const, sorties: 0 };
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

// 两代 F-35A 共用。等待在空架次结束以收齐损失和复盘，命中与全损同拍时优先判定目标。
export function f35aMissionOutcome(frames: readonly FleetFrame[], allCleared: boolean) {
  if (frames.some(frame => frame.flight)) return undefined;
  if (allCleared) return "SUCCESS";
  return frames.every(frame => frame.phase === "lost") ? "FAILED" : undefined;
}

// F-35B 的基地战役仍要求有回收记录且保有飞机。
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
  model: AircraftModel;
  field: MissionSession;
  frames: readonly F[];
  targets: readonly MissionTarget[];
  integrity: Readonly<Record<string, number>>;
  dt: number;
  assignment: (frame: F) => { sortie: Sortie; objective?: string; attackAlongRoute?: boolean } | undefined;
  updateFlight: (frame: F, sortie: Sortie) => F;
  land: (frame: F, landed: F, sortie: Sortie) => F;
}

export function advanceFleet<F extends FleetFrame>(step: FleetStep<F>) {
  const { field, frames, targets, dt } = step;
  const inputs = frames.flatMap((frame) => {
    const flight = step.assignment(frame);
    if (!flight) return [];
    // 只有明确启用沿途攻击的架次才检查所有目标，转场和召回仍不攻击。
    const scope = flight.attackAlongRoute
      ? { routeTargets: targets }
      : { target: targets.find((item) => item.id === flight.objective) };
    return [{ id: frame.id, sortie: flight.sortie, ...scope }];
  });
  const battle = stepFleet(field, inputs, dt, step.model);
  const integrity = { ...step.integrity };
  const log: Caption[] = [];
  const landings: F[] = [];
  const updated = frames.map((frame): F => {
    const update = battle.sorties.find((item) => item.id === frame.id);
    if (!update) return frame;
    const { id, hit, target, sortie } = update;
    if (hit && target && integrity[target.id] > 0) {
      const left = --integrity[target.id];
      log.push([target.id + " 剩余耐久 " + left, target.id + " integrity " + left]);
    }
    if (!update.lost && !update.recovered) {
      return step.updateFlight(sortie.aircraft.payloadRemaining === 0 ? { ...frame, phase: "returning" } : frame, sortie);
    }
    const parked = { ...frame, flight: undefined, parked: sortie.aircraft, lastRoute: sortie.route };
    if (update.lost) {
      log.push([id + " 损失", id + " lost"]);
      return { ...parked, phase: "lost" };
    }
    const landed = step.land(frame, { ...parked, phase: "ready" }, sortie);
    // 改降时仍在飞行，不能计为已回收。
    if (!landed.flight) landings.push(landed);
    return landed;
  });
  return { frames: updated, field: battle.field, integrity, landings, log };
}

// 调用方提供本站可用物资和整备位，队列只按入队时间分配。未提供库存时视为不限量。
export function scheduleService<F extends ServiceFrame>(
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
