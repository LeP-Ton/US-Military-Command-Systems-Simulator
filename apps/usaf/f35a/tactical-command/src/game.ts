import { advanceFleet, depart, fleetMissionSucceeded, fleetNetwork, fleetTargets, readyFrame, type FleetFrame, type SortiePhase } from "@usaf/fleet";
import type { Caption } from "@usaf/sim-core";
import {
  applyCampaignEffects, campaignEffects, createFleetBattlefield, createFlightPlan, createSortie, editFlightPlan,
  getIntelAccessTier, hasTotalIntel, radarReportsForTier, legacyPosition, playable, recordOutcome, restoreProgress, sectorPoint,
} from "@usaf/tactical";
import type { MissionNodeType, NetworkProgress, Stages, GameAction, MissionSession, RouteState, Sortie, Vector2 } from "@usaf/tactical";

export const model = "F-35A";
export const home = sectorPoint(15, 73);
export const frameIds = ["A-01", "A-02", "A-03", "A-04"] as const;
export type FrameId = typeof frameIds[number];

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

export interface Frame extends FleetFrame<Sortie, FrameId> {
  phase: SortiePhase;
  plan?: { route: RouteState };
}

export interface Operation {
  mission: MissionId;
  tick: number;
  frames: Frame[];
  integrity: Record<string, number>;
  recoveries: number;
  status: "planning" | "running";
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
export function previewOperation(state: State, id: MissionId): Operation {
  const mission = missionFor(id);
  return {
    mission: id,
    status: "planning",
    battlefield: battlefieldFor(state, id),
    tick: 0,
    frames: frameIds.map(readyFrame),
    integrity: Object.fromEntries(mission.objectives.map((spec) => [spec.id, spec.integrity])),
    recoveries: 0,
    log: [],
  };
}

export function prepare(state: State, id: MissionId): State {
  if (state.operation || !available(state, id)) return state;
  return {
    ...state,
    result: null,
    fullView: hasTotalIntel(getIntelAccessTier(networkFor(state))),
    operation: previewOperation(state, id),
  };
}

// 起点和回收点都是基地锚点，只有导航航点代表玩家已规划飞行。
function hasWaypoint(route: RouteState): boolean {
  return route.waypoints.some((point) => point.kind === "NAVIGATION");
}

export function hasRoute(frame: Frame): boolean {
  return Boolean(frame.plan && hasWaypoint(frame.plan.route));
}

export function canDispatch(frame: Frame): boolean {
  return frame.phase === "ready" && !frame.flight && hasRoute(frame);
}

export function dispatchableFrames(op: Operation): Frame[] {
  return clearObjectives(op) ? [] : op.frames.filter(canDispatch);
}

export function confirmRoutes(state: State): State {
  const current = state.operation;
  if (!current) return state;
  const ready = dispatchableFrames(current);
  if (!ready.length) return state;
  // 后续确认只派出当前可用的待命机，延续同一战场、在空航班和日志。
  const op: Operation = { ...current, status: "running" };
  log(op, ["出动计划已接收", "Sortie plan received"]);
  op.frames = current.frames.map((frame) => ready.includes(frame) ? launch(op, frame) : frame);
  return { ...state, operation: op };
}

export function objectiveView(op: Operation) {
  return fleetTargets(missionFor(op.mission).objectives, (spec) => op.integrity[spec.id]);
}

export function planFor(frame: Frame) {
  return frame.flight?.route ?? frame.plan?.route ?? createFlightPlan(home, undefined, home);
}

// 仅复用玩家的导航航点。保留已飞完的历史记录，下一架次从基地和第一个航点重新开始。
function draftFromRoute(route: RouteState) {
  const draft = createFlightPlan(home, undefined, home);
  const navigation = route.waypoints
    .filter((point) => point.kind === "NAVIGATION" && point.id !== "objective")
    .map((point) => ({ ...point, position: { ...point.position }, status: "PENDING" as const }));
  draft.waypoints.splice(1, 0, ...navigation);
  return { route: draft };
}

export function editRoute(state: State, frameId: FrameId, action: GameAction): State {
  const op = state.operation;
  const frame = op?.frames.find(({ id }) => id === frameId);
  if (!op || !frame || frame.phase === "lost") return state;
  const route = planFor(frame);
  const edited = editFlightPlan(route, action, Boolean(frame.flight));
  if (route === edited) return state;
  const frames = op.frames.map((item) => {
    if (item.id !== frameId) return item;
    if (item.flight) return { ...item, flight: { ...item.flight, route: edited } };
    // 主动清空也保存空草稿，避免读档时又从上次航线恢复。
    return { ...item, plan: { route: edited } };
  });
  return { ...state, operation: { ...op, frames } };
}

function log(op: Operation, caption: Caption) {
  op.log = [caption, ...op.log].slice(0, 6);
}

function clearObjectives(op: Operation): boolean {
  return Object.values(op.integrity).every((integrity) => integrity <= 0);
}

function launch(op: Operation, frame: Frame): Frame {
  if (!frame.plan) return frame;
  log(op, [frame.id + " 已离场", frame.id + " airborne"]);
  return { ...depart(frame, createSortie(frame.plan.route, model)), plan: undefined };
}

export function endMission(state: State): State {
  const op = state.operation;
  if (op?.status !== "running") return state;
  return { ...state, ...recordOutcome(state, op.mission, false), operation: null, result: null };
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
    model, field: current.battlefield, frames: current.frames, targets: objectiveView(current),
    integrity: current.integrity, dt,
    assignment: (frame) => frame.flight && { sortie: frame.flight, attackAlongRoute: frame.phase === "outbound" },
    updateFlight: (frame, flight) => ({ ...frame, flight }),
    land: (_, landed, sortie) => ({ ...landed, plan: draftFromRoute(sortie.route) }),
  });
  const op: Operation = {
    ...current, tick, battlefield: battle.field, integrity: battle.integrity,
    frames: battle.frames, recoveries: current.recoveries + battle.landings.length,
  };
  for (const entry of battle.log) log(op, entry);
  for (const frame of battle.landings) {
    log(op, [frame.id + " 已返航", frame.id + " recovered"]);
  }

  if (op.frames.every((frame) => frame.phase === "lost")) return finish(state, op);
  const airborne = op.frames.some((frame) => frame.flight);
  if (clearObjectives(op)) {
    return airborne ? { ...state, operation: op } : finish(state, op);
  }

  return { ...state, operation: op };
}

type LegacyFrame = Frame & { leg?: Parameters<typeof legacyPosition>[0] };
type SavedFrame = Omit<Frame, "phase"> & {
  phase: FleetFrame["phase"];
  target?: string;
  included?: boolean;
  order?: { repeat: boolean };
  remaining?: number;
  queuedAt?: number;
};

// 旧档只保留实际航线，旧编组和自动出动标记都不能触发起飞。
function restoreOperation(op: Operation): Operation {
  return {
    ...op,
    // 旧档已在返航的飞机保持原航线，任务恢复正常执行。
    status: op.status === "planning" ? "planning" : "running",
    frames: op.frames.map((frame: SavedFrame): Frame => {
      const { remaining, queuedAt, phase, order, included, plan, target, ...rest } = frame;
      const restoredPhase = phase === "waiting" || phase === "servicing" ? "ready" : phase;
      // 旧档返航后只有历史航线。玩家已修改或清空的草稿始终优先。
      const route = restoredPhase === "ready" ? plan?.route ?? rest.lastRoute : undefined;
      return { ...rest, phase: restoredPhase, plan: route && draftFromRoute(route) };
    }),
    log: op.log.map(([zh, en]) => [zh.replace("，进入整备队列", ""), en.replace(" and queued for service", "")]),
  };
}

export function restoreCampaign(value: unknown, version: number): State | undefined {
  if (!value || typeof value !== "object") return undefined;
  // 旧存档的百分比不再决定权限，唯一依据是实际完成的情报节点。
  const { quality: legacyQuality, bays, ...saved } = value as State & { quality?: number; bays?: number };
  if (!Array.isArray(saved.completed) || typeof saved.seed !== "string" ||
    (saved.operation && !Array.isArray(saved.operation.frames))) return undefined;
  // 已有分层存档沿用旧顺序，避免新第二、三层交换任务后跳关或截断在途任务。
  const previous = !saved.effectVersion && (saved.completed.length || saved.failed?.length || saved.operation);
  const progress = restoreProgress<MissionId>(previous ? previousStages : stages, saved, saved.operation?.mission);
  const state: State = {
    ...saved, ...progress, effectVersion: 1,
    operation: saved.operation && restoreOperation(saved.operation),
    result: saved.result?.snapshot ? { ...saved.result, snapshot: restoreOperation(saved.result.snapshot) } : saved.result,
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
      const destination = leg && frame.phase === "outbound" ? sectorPoint(leg.to.x, leg.to.y) : undefined;
      return {
        ...rest,
        flight: leg ? {
          ...createSortie(createFlightPlan(origin, destination, home), model),
          elapsedMs: undefined,
          fired: frame.phase === "returning",
        } : undefined,
      };
    }),
  } };
}
