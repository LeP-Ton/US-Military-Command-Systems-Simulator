import { advanceFleet, depart, fleetMissionSucceeded, fleetNetwork, fleetTargets, readyFrame, recallFleet, type ServiceFrame } from "@usaf/fleet";
import type { Caption } from "@usaf/sim-core";
import {
  restoreAircraft, restoreSortie, supportsSaveVersion,
  applyCampaignEffects, campaignEffects, createFleetBattlefield, createFlightPlan, createSortie, editFlightPlan,
  getIntelAccessTier, hasTotalIntel, radarReportsForTier, legacyPosition, playable, recordOutcome, restoreProgress, sectorPoint, simulationStepSeconds, updateRecovery,
} from "@usaf/tactical";
import type { MissionNodeType, NetworkProgress, Stages, GameAction, MissionSession, RouteState, Sortie, Vector2 } from "@usaf/tactical";

import {
  advanceService, advanceSupport, admitService, baseIds, canOrder, closureThreshold, initialSupport, orderSupport, recoveryAvailable, sites,
} from "./baseSupport";
import type { BaseId, BaseSupport, ForwardId, SupportOrder } from "./baseSupport";
export { baseIds, capacityUsed, recoveryAvailable, sites } from "./baseSupport";
export type { BaseId, ForwardId } from "./baseSupport";

export const model = "F-35B";
export const maxWindows = 8;
const windowLength = 720;

interface Objective {
  id: string;
  title: Caption;
  point: Vector2;
  strength: number;
  area: ForwardId;
}

// 沿用旧存档的编号和地图种子。编号不触发任何基地操作。
const stages = [
  ["east-open", "west-open"],
  ["east-link", "west-link"],
  ["east-service", "reserve", "west-service"],
  ["east-survey", "rotation", "west-survey"],
  ["final"],
] as const satisfies Stages<string>;
export type MissionId = typeof stages[number][number] | "redeploy";

interface Mission {
  id: MissionId;
  type: MissionNodeType | "TRANSFER";
  objectives: readonly Objective[];
}

const objective = (id: string, title: Caption, x: number, y: number, strength: number, area: ForwardId): Objective =>
  ({ id, title, point: sectorPoint(x, y), strength, area });

export const missions: readonly Mission[] = [
  {
    id: "east-open", type: "INTEL",
    objectives: [objective("E1", ["东区信号站", "East signal site"], 62, 61, 1, "east")],
  },
  {
    id: "west-open", type: "STRIKE",
    objectives: [objective("W1", ["西区雷达保障站", "West radar support site"], 47, 37, 1, "west")],
  },
  {
    id: "east-link", type: "STRIKE",
    objectives: [objective("E2", ["东部雷达维护站", "East maintenance site"], 85, 55, 2, "east")],
  },
  {
    id: "west-link", type: "SEAD",
    objectives: [objective("W2", ["西部防空站", "West defense site"], 56, 21, 2, "west")],
  },
  {
    id: "east-service", type: "SEAD",
    objectives: [objective("E4", ["东岸防空站", "Coastal defense site"], 71, 66, 1, "east")],
  },
  {
    id: "west-survey", type: "SEAD",
    objectives: [objective("W4", ["山谷防空站", "Valley defense site"], 32, 24, 1, "west")],
  },
  {
    id: "rotation", type: "COMMAND_STRIKE",
    objectives: [objective("R2", ["联合指挥中继", "Command relay"], 53, 59, 2, "west")],
  },
  {
    id: "east-survey", type: "INTEL",
    objectives: [objective("E3", ["东区观测点", "East survey site"], 86, 23, 1, "east")],
  },
  {
    id: "west-service", type: "STRIKE",
    objectives: [objective("W3", ["西部雷达保障站", "West support site"], 67, 28, 1, "west")],
  },
  {
    id: "reserve", type: "COMMAND_STRIKE",
    objectives: [objective("R1", ["区域指挥所", "Command post"], 35, 64, 1, "west")],
  },
  {
    id: "final",
    type: "FINAL_STRIKE",
    objectives: [
      objective("F1", ["西区中继", "West relay"], 56, 30, 2, "west"),
      objective("F2", ["东区节点", "East node"], 87, 44, 2, "east"),
      objective("F3", ["南区设施", "South facility"], 62, 83, 1, "east"),
    ],
  },
  {
    id: "redeploy",
    type: "TRANSFER",
    objectives: [],
  },
];


export interface Flight {
  sortie: Sortie;
  origin: BaseId;
  recovery: BaseId;
  fallback?: BaseId;
  objective?: string;
}

export interface Airframe extends ServiceFrame<Flight> {
  base: BaseId;
}

export interface Action {
  mission: MissionId;
  tick: number;
  ending: boolean;
  battlefield: MissionSession;
  returned: number;
  launches: Record<BaseId, number>;
  restricted: BaseId[];
}

export interface DeploymentDraft {
  target: string;
  recovery?: BaseId;
  route?: RouteState;
}

interface Deployment {
  mission: MissionId;
  aircraftId: string;
  drafts: Partial<Record<string, DeploymentDraft>>;
}

export interface State extends NetworkProgress<MissionId>, BaseSupport {
  seed: string;
  used: number;
  windowLimit: number;
  frames: Airframe[];
  integrity: Partial<Record<MissionId, Record<string, number>>>;
  fullView: boolean;
  legacyIntel?: MissionId[];
  action: Action | null;
  deployment?: Deployment;
  result: { mission: MissionId; success: boolean; returned: number; snapshot?: Action; dismissed?: boolean } | null;
  log: Caption[];
}

export function freshCampaign(seed = "CROSSWIND"): State {
  return {
    seed,
    used: 0,
    windowLimit: maxWindows,
    ...initialSupport(),
    frames: ["B-01", "B-02", "B-03", "B-04"].map((id) => ({
      ...readyFrame(id), base: "rear", remaining: 0, queuedAt: 0,
    })),
    completed: [], failed: [],
    integrity: {},
    fullView: false,
    action: null,
    result: null,
    log: [],
  };
}

export function networkFor(state: State) {
  return fleetNetwork(stages, state, "B", (id) => {
    if (state.legacyIntel?.includes(id)) return "INTEL";
    const { type } = missionFor(id);
    if (type === "TRANSFER") throw new Error("转场不属于作战任务网络");
    return type;
  });
}

export function missionFor(id: MissionId): Mission {
  return missions.find((mission) => mission.id === id)!;
}

export function remainingStages(state: State) {
  return (state.legacyStages ?? stages).filter((items: readonly MissionId[]) =>
    !items.some((id) => state.completed.includes(id))).length;
}

export function campaignStatus(state: State): "won" | "lost" | "running" {
  if (state.completed.includes("final")) return "won";
  const wipedOut = state.frames.every((frame) => frame.phase === "lost");
  return wipedOut || (!state.action && state.windowLimit - state.used < remainingStages(state)) ? "lost" : "running";
}

export function available(state: State, id: MissionId): boolean {
  if (state.action || campaignStatus(state) !== "running") return false;
  if (id === "redeploy") {
    return (state.bases.east.active || state.bases.west.active) && state.windowLimit - state.used > remainingStages(state);
  }
  return playable(networkFor(state).nodes.find((node) => node.id === id));
}

export function healthOf(state: State, mission: MissionId, objective: Objective): number {
  return state.integrity[mission]?.[objective.id] ?? objective.strength;
}

function report(state: State, caption: Caption): State {
  return { ...state, log: [caption, ...state.log].slice(0, 6) };
}

function clearObjectives(state: State, mission: Mission): boolean {
  return mission.objectives.every((spec) => healthOf(state, mission.id, spec) <= 0);
}

export function enemyFor(state: State) {
  return campaignEffects(networkFor(state).nodes.filter((node) => node.status === "COMPLETED").map((node) => node.type));
}

export function missionSeed(seed: string, id: MissionId) {
  return [seed, "B", id].join(":");
}

export function battlefieldFor(state: State, id: MissionId) {
  const field = createFleetBattlefield(missionSeed(state.seed, id));
  const targets = objectiveView(state, id);
  const bases = baseIds.map((key) => sites[key].point);
  // 转场没有打击目标，以地图中心作为部署参照，不为玩家新增目标。
  const reference = targets[0] ?? { ...field.target, position: sectorPoint(50, 50) };
  return applyCampaignEffects({ ...field, target: reference }, enemyFor(state), {
    targets: targets.length ? targets : [reference], bases,
    intelTier: getIntelAccessTier(networkFor(state)),
  });
}

export function objectiveView(state: State, mission: MissionId) {
  return fleetTargets(missionFor(mission).objectives, (spec) => healthOf(state, mission, spec));
}

function deploymentFor(state: State, id: MissionId): Deployment {
  if (state.deployment?.mission === id) return state.deployment;
  const aircraft = state.frames.find((frame) => frame.phase === "ready") ?? state.frames[0];
  return { mission: id, aircraftId: aircraft.id, drafts: {} };
}

export function prepare(state: State, id: MissionId): State {
  if (!available(state, id)) return state;
  return { ...state, fullView: hasTotalIntel(getIntelAccessTier(networkFor(state))), deployment: deploymentFor(state, id), result: null };
}

export function updateDraft(state: State, id: string, draft: DeploymentDraft): State {
  const { deployment } = state;
  if (!deployment || state.action?.ending || !state.frames.some((frame) => frame.id === id && frame.phase === "ready")) return state;
  return { ...state, deployment: { ...deployment, drafts: { ...deployment.drafts, [id]: draft } } };
}

export function start(state: State, id: MissionId): State {
  if (!available(state, id)) return state;
  return report({
    ...state,
    used: state.used + 1,
    fullView: state.deployment?.mission === id ? state.fullView : hasTotalIntel(getIntelAccessTier(networkFor(state))),
    deployment: deploymentFor(state, id),
    result: null,
    action: {
      mission: id, tick: 0, ending: false, returned: 0,
      battlefield: battlefieldFor(state, id),
      launches: { rear: 0, east: 0, west: 0 },
      restricted: baseIds.filter((site) => site !== "rear" && state.bases[site].activity >= closureThreshold),
    },
  }, ["行动时段已启用", "Operation window opened"]);
}

function applyFlight(state: State, id: string, patch: Partial<Airframe>): State {
  return { ...state, frames: state.frames.map((frame) => frame.id === id ? { ...frame, ...patch } : frame) };
}

export function dispatch(state: State, id: string, objectiveId: string, recovery: BaseId, route?: RouteState): State {
  const action = state.action;
  const frame = state.frames.find((item) => item.id === id);
  if (!action || action.ending || !frame || frame.phase !== "ready" || !recoveryAvailable(state, frame, recovery)) return state;
  const mission = missionFor(action.mission);
  const target = mission.objectives.find((spec) => spec.id === objectiveId);
  const needsVerification = mission.objectives.length > 0 && clearObjectives(state, mission) && action.returned === 0;
  if (objectiveId && (!target || (healthOf(state, action.mission, target) <= 0 && !needsVerification))) return state;
  if (!target && (recovery === frame.base || !state.bases[recovery].active)) return state;

  const flight: Flight = {
    sortie: createSortie(route ?? createFlightPlan(sites[frame.base].point, target?.point, sites[recovery].point), model),
    origin: frame.base,
    recovery,
    fallback: state.bases[recovery].active ? undefined : frame.base,
    objective: target?.id,
  };
  const next = applyFlight(state, id, depart(frame, flight, !target));
  const deployment = next.deployment;
  const drafts = { ...deployment?.drafts };
  delete drafts[id];
  return report({
    ...next,
    deployment: deployment && { ...deployment, drafts },
    action: { ...action, launches: { ...action.launches, [frame.base]: action.launches[frame.base] + 1 } },
  }, [id + " 已离场 → " + (target?.id ?? sites[recovery].title[0]), id + " departed → " + (target?.id ?? sites[recovery].title[1])]);
}

function returning(flight: Flight, recovery: BaseId = flight.recovery): Flight {
  return {
    ...flight, objective: undefined, recovery,
    sortie: updateRecovery(flight.sortie, sites[recovery].point, true),
  };
}

export function reassignRecovery(state: State, id: string, recovery: BaseId): State {
  const frame = state.frames.find((item) => item.id === id);
  if (!frame?.flight || !state.bases[recovery].active || !recoveryAvailable(state, frame, recovery)) return state;
  const flight = frame.flight;
  return applyFlight(state, id, {
    flight: {
      ...flight, recovery, fallback: undefined,
      sortie: updateRecovery(flight.sortie, sites[recovery].point),
    },
  });
}

export function editAirborneRoute(state: State, id: string, action: GameAction): State {
  const flight = state.frames.find((frame) => frame.id === id)?.flight;
  if (!flight || state.action?.ending) return state;
  const route = editFlightPlan(flight.sortie.route, action, true);
  return route === flight.sortie.route ? state : applyFlight(state, id, { flight: { ...flight, sortie: { ...flight.sortie, route } } });
}

function requestReturn(state: State): State {
  const action = state.action;
  if (!action || action.ending) return state;
  const frames = recallFleet(state.frames, (frame, flight) => {
    const recovery = state.bases[flight.recovery].active ? flight.recovery : flight.fallback ?? flight.origin;
    return { ...frame, flight: returning(flight, recovery) };
  });
  return report({ ...state, action: { ...action, ending: true }, frames },
    ["行动窗口关闭，等待在空飞机回收", "Window closed. Recovering airborne aircraft."]);
}

export const endAction = requestReturn;

export function endMission(state: State): State {
  const { action } = state;
  if (!action) return state;
  // 取消未落地的转场和预约。原基地若已被其他落地飞机占满，改在后方主基地待整备。
  const parked: Record<BaseId, number> = { rear: 0, east: 0, west: 0 };
  for (const frame of state.frames) {
    if (!frame.flight && frame.phase !== "lost") parked[frame.base]++;
  }
  const frames = state.frames.map((frame): Airframe => {
    if (!frame.flight) return frame;
    const { origin } = frame.flight;
    const base = state.bases[origin].active && parked[origin] < sites[origin].capacity ? origin : "rear";
    parked[base]++;
    return { ...frame, base, flight: undefined, phase: "waiting", queuedAt: action.tick, remaining: 0 };
  });
  const progress = action.mission === "redeploy" ? {} : recordOutcome(state, action.mission, false);
  return report({
    ...state, ...progress, ...advanceSupport(state, action.launches),
    frames, action: null, deployment: undefined, result: null,
  }, ["任务已结束，已用时段和现有进展保留", "Mission ended. Window spent and progress retained."]);
}

export function supportAvailable(state: State, id: ForwardId, order: SupportOrder): boolean {
  if (state.action || state.deployment || campaignStatus(state) !== "running") return false;
  return (order === "ship" || state.windowLimit - state.used > remainingStages(state)) && canOrder(state, id, order);
}

export function executeSupport(state: State, id: ForwardId, order: SupportOrder): State {
  if (!supportAvailable(state, id, order)) return state;
  const [zh, en] = sites[id].title;
  const captions: Record<SupportOrder, Caption> = {
    deploy: [zh + "已启用，后方调入 2 包保障", en + " opened with 2 packs from the main base"],
    connect: [zh + "补给线已开通", en + " supply line established"],
    ship: [zh + "已预拨 1 包保障", en + " delivery scheduled"],
  };
  return report({
    ...state, ...orderSupport(state, id, order),
    used: state.used + (order === "ship" ? 0 : 1),
  }, captions[order]);
}

function finish(state: State, action: Action): State {
  const mission = missionFor(action.mission);
  const delivered = state.deliveries.east + state.deliveries.west;
  const success = action.mission === "redeploy"
    ? action.returned > 0 || delivered > 0
    : fleetMissionSucceeded(state.frames, clearObjectives(state, mission), action.returned);

  const progress = action.mission === "redeploy" ? {} : recordOutcome(state, action.mission, success);
  const next = { ...state, ...progress };
  const unlocked = success && mission.type === "INTEL" && hasTotalIntel(getIntelAccessTier(networkFor(next)));
  return report({
    ...next, ...advanceSupport(state, action.launches),
    fullView: state.fullView || unlocked,
    action: null,
    deployment: undefined,
    result: { mission: action.mission, success, returned: action.returned, snapshot: action },
  }, delivered
    ? [delivered + " 包保障已到货", delivered + " service packs delivered"]
    : ["行动已结算", "Operation settled"]);
}

export function tick(state: State, dt = simulationStepSeconds): State {
  if (!state.action) return state;
  let next: State = { ...state, action: { ...state.action, tick: state.action.tick + dt } };
  if (next.action!.tick >= windowLength) next = requestReturn(next);
  const active = next.action!;
  const mission = missionFor(active.mission);
  const objectives = objectiveView(next, mission.id);
  const integrity = Object.fromEntries(mission.objectives.map((spec) => [spec.id, healthOf(next, mission.id, spec)]));
  const battle = advanceFleet({
    model, field: active.battlefield, frames: advanceService(next.frames, active.restricted, dt), targets: objectives, integrity, dt,
    assignment: (frame) => frame.flight,
    updateFlight: (frame, sortie) => ({ ...frame, flight: { ...frame.flight!, sortie } }),
    land: (frame, landed, sortie) => {
      const flight = frame.flight!;
      // 旧版在途任务可以预约未开放的基地，恢复后按原备降点回收。
      if (!next.bases[flight.recovery].active) {
        return { ...frame, phase: "returning", flight: returning({ ...flight, sortie }, flight.fallback ?? flight.origin) };
      }
      return { ...landed, base: flight.recovery, phase: "waiting", queuedAt: active.tick };
    },
  });
  next = {
    ...next, frames: battle.frames,
    action: { ...active, battlefield: battle.field, returned: active.returned + battle.landings.length },
    integrity: mission.id === "redeploy" ? next.integrity : { ...next.integrity, [mission.id]: battle.integrity },
  };
  for (const entry of battle.log) next = report(next, entry);
  for (const frame of battle.landings) {
    const [zh, en] = sites[frame.base].title;
    next = report(next, [frame.id + " 已回收至" + zh, frame.id + " recovered at " + en]);
  }
  const action = next.action!;
  const airborne = next.frames.some((frame) => frame.flight);
  const recoveredAndClear = action.mission !== "redeploy" && action.returned > 0 && clearObjectives(next, mission);
  if (!airborne && (action.ending || recoveredAndClear || next.frames.every((frame) => frame.phase === "lost"))) {
    return finish(next, action);
  }
  return action.ending ? next : admitService(next);
}

export function secondsLeft(action: Action): number {
  return Math.max(0, windowLength - action.tick);
}

type LegacyFlight = Omit<Flight, "sortie"> & { leg: Parameters<typeof legacyPosition>[0] };

export function restoreCampaign(value: unknown, version: number): State | undefined {
  if (!value || typeof value !== "object" || !supportsSaveVersion(version)) return undefined;
  const { reports, ...state } = value as State & { reports?: unknown };
  if (typeof state.seed !== "string" || !Array.isArray(state.frames) || !state.frames.length || !Array.isArray(state.completed) ||
    !Array.isArray(state.log) || !state.bases || !baseIds.every((id) => Boolean(state.bases[id])) ||
    !state.integrity || !state.deliveries) return undefined;
  const action = state.action;
  if (action && !missions.some((mission) => mission.id === action.mission)) return undefined;
  const savedDeployment = state.deployment;
  const deployment = savedDeployment?.drafts && missions.some((mission) => mission.id === savedDeployment.mission) &&
    state.frames.some((frame) => frame.id === savedDeployment.aircraftId) ? savedDeployment : undefined;
  const active = action?.mission ?? deployment?.mission;
  const progress = restoreProgress<MissionId>(stages, state, active === "redeploy" ? undefined : active);
  // 兼容旧版扩建存档。保留库存、基地和驻机，席位取基地固定规格。
  const bases = { ...state.bases };
  const defaults = initialSupport();
  for (const id of baseIds) bases[id] = { ...bases[id], bays: defaults.bases[id].bays };
  // 旧 B-02、B-10 的历史战果仍是情报行动。仅按已完成的任务认定，不使用旧报告的地区或时效。
  const legacyIntel = state.completed.filter((id) =>
    (id === "west-open" || id === "west-survey") && (reports !== undefined || state.legacyIntel?.includes(id)));
  const restored: State = { ...state, ...progress, bases, deployment, legacyIntel: legacyIntel.length ? legacyIntel : undefined };
  const tier = getIntelAccessTier(networkFor(restored));
  restored.fullView = hasTotalIntel(tier) && (state.fullView ?? true);
  if (!Number.isInteger(state.windowLimit)) {
    // 旧战役共六个时段。保留原有败局，进行中的存档至少留足余下阶段和已规划的调动。
    const paidStage = action && action.mission !== "redeploy" ? 1 : 0;
    const pendingMove = !action && active === "redeploy" ? 1 : 0;
    restored.windowLimit = !action && state.used >= 6 ? 6
      : Math.max(maxWindows, state.used + remainingStages(restored) - paidStage + pendingMove);
  }
  restored.frames = state.frames.map((frame) => ({
    ...frame, parked: frame.parked && restoreAircraft(frame.parked, model, true),
    flight: frame.flight?.sortie && { ...frame.flight, sortie: restoreSortie(frame.flight.sortie, model) },
  }));
  if (!action) return { ...restored, action: null };
  if (version >= 2 && action.battlefield) {
    const field = action.battlefield;
    return {
      ...restored, deployment: deploymentFor(restored, action.mission),
      action: reports === undefined ? action : { ...action, battlefield: {
        ...field, radarIntel: radarReportsForTier(field.seed, field.radars, tier),
      } },
    };
  }
  if (version !== 1) return undefined;
  // 保留战果、据点库存和回收预约，旧航段进度转换为共享地图的当前位置。
  return { ...restored,
    deployment: deploymentFor(restored, action.mission),
    action: { ...action, tick: Math.max(0, action.tick) * 20, battlefield: battlefieldFor(restored, action.mission) },
    frames: state.frames.map((frame) => {
      const flight = frame.flight as unknown as LegacyFlight | undefined;
      if (!flight?.leg) return { ...frame, remaining: frame.remaining * 8, queuedAt: frame.queuedAt * 20, flight: undefined };
      const { leg, ...order } = flight;
      const target = frame.phase === "outbound" ? missionFor(action.mission).objectives.find(({ id }) => id === order.objective)?.point : undefined;
      const sortie = createSortie(createFlightPlan(legacyPosition(leg), target, sites[order.recovery].point), model);
      sortie.elapsedMs = undefined;
      if (frame.phase === "returning" && order.objective) sortie.aircraft.payloadRemaining = 0;
      return { ...frame, flight: { ...order, sortie } };
    }),
  };
}
