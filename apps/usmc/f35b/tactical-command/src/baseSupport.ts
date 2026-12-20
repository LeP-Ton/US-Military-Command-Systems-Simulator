import { scheduleService } from "@usaf/fleet";
import type { Caption } from "@usaf/sim-core";
import { sectorPoint, type Vector2 } from "@usaf/tactical";
import type { Airframe, State } from "./game";

export const baseIds = ["rear", "east", "west"] as const;
export type BaseId = typeof baseIds[number];
export type ForwardId = Exclude<BaseId, "rear">;
const serviceTime = 24;
export const closureThreshold = 3;

export interface BaseSite {
  title: Caption;
  point: Vector2;
  capacity: number;
}

export const sites: Record<BaseId, BaseSite> = {
  rear: { title: ["后方主基地", "Main base"], point: sectorPoint(14, 70), capacity: 4 },
  east: { title: ["东部前进基地", "East forward base"], point: sectorPoint(74, 74), capacity: 2 },
  west: { title: ["西部前进基地", "West forward base"], point: sectorPoint(39, 25), capacity: 2 },
};

interface Base {
  active: boolean;
  linked: boolean;
  stock: number;
  bays: number;
  activity: number;
}

export interface BaseSupport {
  bases: Record<BaseId, Base>;
  deliveries: Record<ForwardId, number>;
}

export type SupportOrder = "deploy" | "connect" | "ship";

export function initialSupport(): BaseSupport {
  return {
    bases: {
      rear: { active: true, linked: false, stock: 12, bays: 2, activity: 0 },
      east: { active: false, linked: false, stock: 0, bays: 1, activity: 0 },
      west: { active: false, linked: false, stock: 0, bays: 1, activity: 0 },
    },
    deliveries: { east: 0, west: 0 },
  };
}

// 按时段结算运输与整备负荷，完全不读取作战任务的类型或成败。
export function advanceSupport(support: BaseSupport, launches?: Record<BaseId, number>): BaseSupport {
  const bases = { ...support.bases };
  for (const id of ["east", "west"] as const) {
    const base = bases[id];
    const uses = launches?.[id] ?? 0;
    bases[id] = {
      ...base, stock: base.stock + support.deliveries[id],
      activity: uses === 0 ? 0 : Math.min(closureThreshold, base.activity + uses),
    };
  }
  return { bases, deliveries: { east: 0, west: 0 } };
}

export function canOrder(support: BaseSupport, id: ForwardId, order: SupportOrder): boolean {
  const { bases, deliveries } = support;
  const base = bases[id];
  switch (order) {
    case "deploy": return !base.active && bases.rear.stock >= 2;
    case "connect": return base.active && !base.linked;
    case "ship": return base.active && base.linked && deliveries[id] < 2 && bases.rear.stock > 0;
  }
}

export function orderSupport(support: BaseSupport, id: ForwardId, order: SupportOrder): BaseSupport {
  if (!canOrder(support, id, order)) return support;
  const bases = { ...support.bases };
  if (order === "ship") {
    bases.rear = { ...bases.rear, stock: bases.rear.stock - 1 };
    return { bases, deliveries: { ...support.deliveries, [id]: support.deliveries[id] + 1 } };
  }
  if (order === "deploy") {
    bases.rear = { ...bases.rear, stock: bases.rear.stock - 2 };
    bases[id] = { ...bases[id], active: true, stock: bases[id].stock + 2 };
  } else {
    bases[id] = { ...bases[id], linked: true };
  }
  return advanceSupport({ bases, deliveries: support.deliveries });
}

export function capacityUsed(state: State, base: BaseId, ignoredFrame?: string): number {
  return state.frames.filter((frame) => {
    if (frame.id === ignoredFrame || frame.phase === "lost") return false;
    if (frame.flight) return frame.flight.recovery === base || frame.flight.fallback === base;
    return frame.base === base;
  }).length;
}

export function recoveryAvailable(state: State, frame: Airframe, base: BaseId): boolean {
  return state.bases[base].active && capacityUsed(state, base, frame.id) < sites[base].capacity;
}

// 只推进本步开始前已占用席位的飞机，新落地的飞机在回收结算后入队。
export function advanceService(frames: Airframe[], restricted: readonly BaseId[], dt: number): Airframe[] {
  return frames.map((frame) => {
    if (frame.phase !== "servicing" || restricted.includes(frame.base)) return frame;
    const remaining = Math.max(0, frame.remaining - dt);
    return { ...frame, remaining, phase: remaining ? "servicing" : "ready", parked: remaining ? frame.parked : undefined };
  });
}

export function admitService(state: State): State {
  const action = state.action!;
  let frames = state.frames;
  const bases = { ...state.bases };
  for (const id of baseIds) {
    if (!bases[id].active || action.restricted.includes(id)) continue;
    const { bays, stock } = bases[id];
    const queue = scheduleService(frames, bays, serviceTime, (frame) => frame.base === id, stock);
    if (!queue.count) continue;
    bases[id] = { ...bases[id], stock: stock - queue.count };
    frames = queue.frames;
  }
  return { ...state, bases, frames };
}
