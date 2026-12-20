import { advanceFleet, depart, fleetMissionSucceeded, fleetNetwork, fleetTargets, readyFrame, recallFleet, type FleetFrame, scheduleService } from "@usaf/fleet";
import type { Caption } from "@usaf/sim-core";
import {
  applyCampaignEffects, campaignEffects, createFleetBattlefield, createFlightPlan, createSortie, editFlightPlan,
  getIntelAccessTier, hasTotalIntel, radarReportsForTier, legacyPosition, playable, recordOutcome, restoreProgress, sectorPoint, updateRecovery,
} from "@usaf/tactical";
import type { MissionNodeType, NetworkProgress, Stages, GameAction, MissionSession, RouteState, Sortie, Vector2 } from "@usaf/tactical";

export const home = sectorPoint(15, 73);
export const frameIds = ["A-01", "A-02", "A-03", "A-04"] as const;
export type FrameId = typeof frameIds[number];

export const serviceTime = 20;
export const serviceBays = 1;

interface Objective {
  id: string;
  title: Caption;
  point: Vector2;
  integrity: number;
}

// 任务编号还用于地图种子和历史航线。保留它们，任务语义只由 type 定义。
const previousStages = [
  ["survey", "turnaround"],
  ["fusion", "hangar"],
  ["service", "crew", "relay"],
  ["payload", "screen"],
  ["final"],
] as const satisfies Stages<string>;
const stages = [
  ["survey", "turnaround"],
  ["service", "relay"],
  ["fusion", "crew", "hangar"],
  ["payload", "screen"],
  ["final"],
] as const satisfies Stages<string>;
export type MissionId = typeof stages[number][number];

export interface Mission {
  id: MissionId;
  type: MissionNodeType;
  objectives: readonly Objective[];
}

const objective = (id: string, title: Caption, x: number, y: number, integrity: number): Objective =>
  ({ id, title, point: sectorPoint(x, y), integrity });

export const missions: readonly Mission[] = [
  {
    id: "survey", type: "INTEL",
    objectives: [
      objective("S1", ["松林信号站", "Pine signal station"], 53, 32, 2),
      objective("S2", ["绿区中继", "Green relay"], 76, 64, 2),
    ],
  },
  {
    id: "turnaround", type: "STRIKE",
    objectives: [
      objective("T1", ["北区维修站", "North maintenance site"], 48, 34, 2),
      objective("T2", ["南区维修站", "South maintenance site"], 68, 69, 2),
    ],
  },
  {
    id: "fusion", type: "INTEL",
    objectives: [
      objective("V1", ["边区信号站", "Boundary signal station"], 58, 27, 2),
      objective("V2", ["北岸数据站", "North data site"], 82, 50, 2),
    ],
  },
  {
    id: "hangar", type: "SEAD",
    objectives: [
      objective("H1", ["沿岸设施", "Coastal site"], 64, 43, 3),
      objective("H2", ["南岸设施", "South coast site"], 79, 72, 1),
    ],
  },
  {
    id: "service", type: "SEAD",
    objectives: [
      objective("L1", ["北区防空站", "North defense site"], 46, 42, 2),
      objective("L2", ["东区防空站", "East defense site"], 71, 68, 2),
    ],
  },
  {
    id: "crew", type: "STRIKE",
    objectives: [
      objective("C1", ["河谷站", "Valley site"], 32, 47, 1),
      objective("C2", ["山脊站", "Ridge site"], 52, 61, 2),
      objective("C3", ["港区站", "Port site"], 65, 76, 2),
    ],
  },
  {
    id: "relay", type: "COMMAND_STRIKE",
    objectives: [
      objective("D1", ["高地中继", "Hill relay"], 56, 26, 3),
      objective("D2", ["河口中继", "Estuary relay"], 75, 68, 2),
    ],
  },
  {
    id: "payload", type: "COMMAND_STRIKE",
    objectives: [
      objective("P1", ["北区指挥站", "North command post"], 46, 29, 2),
      objective("P2", ["东区指挥站", "East command post"], 83, 52, 2),
      objective("P3", ["南区指挥站", "South command post"], 58, 77, 2),
    ],
  },
  {
    id: "screen", type: "STRIKE",
    objectives: [
      objective("J1", ["外围站", "Outer station"], 48, 41, 3),
      objective("J2", ["东岸站", "East bank station"], 64, 72, 3),
    ],
  },
  {
    id: "final",
    type: "FINAL_STRIKE",
    objectives: [
      objective("F1", ["北区核心", "North complex"], 57, 25, 3),
      objective("F2", ["东部节点", "East node"], 81, 42, 2),
      objective("F3", ["南部节点", "South node"], 65, 77, 2),
    ],
  },
];

export interface Order {
  target: string;
  repeat: boolean;
}

export interface Frame extends FleetFrame<Sortie, FrameId> {
  order: Order;
  plan?: { objectiveId: string; route: RouteState };
  target?: string;
}

export interface Operation {
  mission: MissionId;
  tick: number;
  frames: Frame[];
  integrity: Record<string, number>;
  recoveries: number;
  status: "planning" | "running" | "recalling";
  battlefield: MissionSession;
  log: Caption[];
}

export interface State extends NetworkProgress<MissionId> {
  fullView: boolean;
  effectVersion: 1;
  seed: string;
  operation: Operation | null;
  result: { mission: MissionId; success: boolean; recoveries: number; losses: number; snapshot?: Operation; dismissed?: boolean } | null;
}

export function freshCampaign(seed = "LIGHTNING"): State {
  return { completed: [], failed: [], fullView: false, effectVersion: 1, seed, operation: null, result: null };
}

export function networkFor(state: State) {
  return fleetNetwork(stages, state, "A", (id) => missionFor(id).type);
}

export function missionFor(id: MissionId): Mission {
  return missions.find((mission) => mission.id === id)!;
}

export function available(state: State, id: MissionId): boolean {
  return !state.operation && playable(networkFor(state).nodes.find((node) => node.id === id));
}

export function enemyFor(state: State) {
  return campaignEffects(state.completed.map((id) => missionFor(id).type));
}

export function missionSeed(seed: string, id: MissionId) {
  return [seed, "A", id].join(":");
}

function battlefieldFor(state: State, id: MissionId) {
  const field = createFleetBattlefield(missionSeed(state.seed, id));
  const baseline = id === "survey" ? { ...field, radarScanRateModifier: 0.55 } : field;
  return applyCampaignEffects(baseline, enemyFor(state), { intelTier: getIntelAccessTier(networkFor(state)) });
}

// 与出动规划共用战场生成逻辑。只读预览不进入战役状态，不能通过它出动。
export function previewOperation(state: State, id: MissionId, assigned: readonly FrameId[] = []): Operation {
  const mission = missionFor(id);
  return {
    mission: id,
    status: "planning",
    battlefield: battlefieldFor(state, id),
    tick: 0,
    frames: frameIds.map((frameId): Frame => ({
      ...readyFrame(frameId),
      order: { target: "", repeat: assigned.includes(frameId) },
    })),
    integrity: Object.fromEntries(mission.objectives.map((spec) => [spec.id, spec.integrity])),
    recoveries: 0,
    log: [],
  };
}

export function prepare(state: State, id: MissionId, assigned: readonly FrameId[] = ["A-01", "A-02"]): State {
  if (state.operation || !available(state, id)) return state;
  return {
    ...state,
    result: null,
    fullView: hasTotalIntel(getIntelAccessTier(networkFor(state))),
    operation: previewOperation(state, id, assigned),
  };
}

export function start(state: State, id: MissionId, assigned?: readonly FrameId[]): State {
  if (state.operation && (state.operation.status !== "planning" || state.operation.mission !== id)) return state;
  const planned = state.operation ? state : prepare(state, id, assigned);
  const op = planned.operation;
  if (!op || !op.frames.some((frame) => frame.order.repeat)) return planned;
  return { ...planned, operation: { ...op, status: "running", log: [["出动计划已接收", "Sortie plan received"]] } };
}

export function updateOrder(state: State, id: FrameId, changes: Partial<Order>): State {
  const current = state.operation;
  if (!current || current.status === "recalling") return state;
  const frames = current.frames.map((frame) => {
    if (frame.id !== id || frame.phase === "lost") return frame;
    return { ...frame, order: { ...frame.order, ...changes }, plan: changes.target === undefined ? frame.plan : undefined };
  });
  return { ...state, operation: { ...current, frames } };
}

export function objectiveView(op: Operation) {
  return fleetTargets(missionFor(op.mission).objectives, (spec) => op.integrity[spec.id]);
}

export function planFor(op: Operation, frame: Frame, objective = selectedObjective(op, frame)) {
  if (frame.flight) return frame.flight.route;
  if (objective && frame.plan?.objectiveId === objective.id) return frame.plan.route;
  return createFlightPlan(home, objective?.point, home);
}

export function editRoute(state: State, frameId: FrameId, action: GameAction): State {
  const op = state.operation;
  const frame = op?.frames.find(({ id }) => id === frameId);
  if (!op || !frame || op.status === "recalling" || frame.phase === "lost") return state;
  const route = planFor(op, frame);
  const edited = action.type === "RESET" && !frame.flight
    ? createFlightPlan(home, selectedObjective(op, frame)?.point, home)
    : editFlightPlan(route, action, Boolean(frame.flight));
  if (route === edited) return state;
  const objective = selectedObjective(op, frame);
  if (!frame.flight && !objective) return state;
  const frames = op.frames.map((item) => item.id !== frameId ? item : item.flight
    ? { ...item, flight: { ...item.flight, route: edited } }
    : { ...item, plan: { objectiveId: objective!.id, route: edited } });
  return { ...state, operation: { ...op, frames } };
}

function log(op: Operation, caption: Caption) {
  op.log = [caption, ...op.log].slice(0, 6);
}

export function recall(state: State): State {
  const op = state.operation;
  if (!op || op.status !== "running") return state;
  const next: Operation = {
    ...op,
    status: "recalling",
    frames: recallFleet(op.frames, (frame, flight) => ({
      ...frame, flight: updateRecovery(flight, home, true), target: undefined,
    })),
  };
  log(next, ["取消后续出动，回收在空机群", "Further sorties cancelled. Recovering airborne aircraft."]);
  return { ...state, operation: next };
}

function clearObjectives(op: Operation): boolean {
  return Object.values(op.integrity).every((integrity) => integrity <= 0);
}

export function selectedObjective(op: Operation, frame: Frame) {
  const remaining = missionFor(op.mission).objectives.filter((target) =>
    op.integrity[target.id] > 0 && (!frame.order.target || frame.order.target === target.id),
  );
  const availableTargets = remaining.map((target) => ({
    target,
    inbound: op.frames.filter((other) => other.phase === "outbound" && other.target === target.id).length,
  })).filter(({ target, inbound }) => inbound < op.integrity[target.id]);
  const planned = availableTargets.find(({ target }) => target.id === frame.plan?.objectiveId);
  if (planned) return planned.target;
  if (op.status === "planning" && !frame.order.target && availableTargets.length) {
    const order = op.frames.filter((item) => item.order.repeat).findIndex(({ id }) => id === frame.id);
    return availableTargets[Math.max(0, order) % availableTargets.length].target;
  }
  return availableTargets.sort((left, right) => left.inbound - right.inbound)[0]?.target;
}

function launch(op: Operation, frame: Frame): Frame {
  const target = selectedObjective(op, frame);
  if (!target) return frame;
  log(op, [frame.id + " 已离场 → " + target.id, frame.id + " airborne → " + target.id]);
  return { ...depart(frame, createSortie(planFor(op, frame, target))), target: target.id };
}

function finish(state: State, op: Operation): State {
  const success = fleetMissionSucceeded(op.frames, clearObjectives(op), op.recoveries);
  const next = { ...state, ...recordOutcome(state, op.mission, success) };
  const unlocked = success && missionFor(op.mission).type === "INTEL" && hasTotalIntel(getIntelAccessTier(networkFor(next)));
  return {
    ...next,
    operation: null,
    fullView: state.fullView || unlocked,
    result: {
      mission: op.mission,
      success,
      recoveries: op.recoveries,
      losses: op.frames.filter((frame) => frame.phase === "lost").length,
      snapshot: op,
    },
  };
}

export function tick(state: State, dt = 0.05): State {
  const current = state.operation;
  if (!current || current.status === "planning") return state;
  const tick = current.tick + dt;
  const battle = advanceFleet({
    field: current.battlefield, frames: current.frames, targets: objectiveView(current),
    integrity: current.integrity, tick, dt,
    assignment: (frame) => frame.flight && { sortie: frame.flight, objective: frame.target },
    updateFlight: (frame, flight) => ({ ...frame, flight }),
    land: (frame, landed, _sortie, missed) => ({
      ...landed, target: undefined, order: missed ? { ...frame.order, repeat: false } : frame.order,
    }),
  });
  const op: Operation = {
    ...current, tick, battlefield: battle.field, integrity: battle.integrity,
    frames: battle.frames, recoveries: current.recoveries + battle.landings.length,
  };
  for (const entry of battle.log) log(op, entry);
  for (const frame of battle.landings) {
    log(op, [frame.id + " 已返航，进入整备队列", frame.id + " recovered and queued for service"]);
  }

  if (op.frames.every((frame) => frame.phase === "lost")) return finish(state, op);
  const airborne = op.frames.some((frame) => frame.flight);
  if (clearObjectives(op) || op.status === "recalling") {
    return airborne ? { ...state, operation: op } : finish(state, op);
  }

  op.frames = scheduleService(op.frames, serviceBays, serviceTime).frames;
  for (const [index, frame] of op.frames.entries()) {
    if (frame.phase === "ready" && frame.order.repeat) op.frames[index] = launch(op, frame);
  }
  return { ...state, operation: op };
}

type LegacyFrame = Frame & { leg?: Parameters<typeof legacyPosition>[0] };

export function restoreCampaign(value: unknown, version: number): State | undefined {
  if (!value || typeof value !== "object") return undefined;
  // 旧存档的百分比不再决定权限，唯一依据是实际完成的情报节点。
  const { quality: legacyQuality, ...saved } = value as State & { quality?: number };
  if (!Array.isArray(saved.completed) || typeof saved.seed !== "string" ||
    (saved.operation && !Array.isArray(saved.operation.frames))) return undefined;
  // 已有分层存档沿用旧顺序，避免新第二、三层交换任务后跳关或截断在途任务。
  const previous = !saved.effectVersion && (saved.completed.length || saved.failed?.length || saved.operation);
  const progress = restoreProgress<MissionId>(previous ? previousStages : stages, saved, saved.operation?.mission);
  const state: State = {
    ...saved, ...progress, effectVersion: 1,
    legacyStages: progress.legacyStages ?? (previous ? previousStages : undefined),
  };
  const tier = getIntelAccessTier(networkFor(state));
  state.fullView = hasTotalIntel(tier) && (saved.fullView ?? true);
  const op = state.operation;
  if (!op) return { ...state, operation: null };
  if (!missions.some((mission) => mission.id === op.mission)) return undefined;
  if (version === 2 && op.battlefield) {
    if (legacyQuality === undefined) return state;
    // 仅迁移旧报告，保留在途飞机、航线、天气和敌方模拟状态。
    const field = op.battlefield;
    return { ...state, operation: { ...op, battlefield: {
      ...field, radarIntel: radarReportsForTier(field.seed, field.radars, tier),
    } } };
  }
  if (version !== 1) return undefined;
  // 旧版只有航段进度，现役机从该位置接续原任务，之后由共享战场处理。
  return { ...state, operation: {
    ...op, tick: Math.max(0, op.tick) * 10,
    battlefield: battlefieldFor(state, op.mission),
    frames: op.frames.map((frame: LegacyFrame) => {
      const { leg, ...rest } = frame;
      const origin = leg ? legacyPosition(leg) : home;
      const nextTarget = frame.phase === "outbound" ? missionFor(op.mission).objectives.find((spec) => spec.id === frame.target)?.point : undefined;
      return {
        ...rest, remaining: frame.remaining * 10, queuedAt: frame.queuedAt * 10,
        flight: leg ? {
          ...createSortie(createFlightPlan(origin, nextTarget, home)),
          elapsedMs: undefined,
          fired: frame.phase === "returning",
        } : undefined,
      };
    }),
  } };
}
