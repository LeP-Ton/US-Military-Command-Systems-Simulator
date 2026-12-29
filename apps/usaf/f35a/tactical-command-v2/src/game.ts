import { markTerrain, type terrainFor } from "@usaf/tactical-v2/terrain";
import { stepFleet } from "@usaf/tactical-v2/fleet";
import { depart, f35aMissionOutcome, fleetNetwork, fleetTargets, readyFrame, type FleetFrame, type SortiePhase } from "@usaf/fleet";
import {
  appendEvents, routeEditEvents, campaignEffects, createFlightPlan, createGameEvent, createSortie, editFlightPlan,
  getIntelAccessTier, hasTotalIntel, playable, prepareAirMission, recordOutcome, simulationStepSeconds,
} from "@usaf/tactical";
import type { NetworkProgress, GameAction, MissionSession, RouteState, Sortie, ThreatStage, Vector2 } from "@usaf/tactical";
import { frameIds, home, missionFor, missionSeed, model, stages, targetPlacement, type FrameId, type MissionId } from "./missions";
export * from "./missions";

export interface Frame extends FleetFrame<Sortie, FrameId> {
  phase: SortiePhase;
  plannedRoute?: RouteState;
}

export interface Operation {
  mission: MissionId;
  origin: Vector2;
  positions: Vector2[];
  frames: Frame[];
  integrity: Record<string, number>;
  recoveries: number;
  status: "planning" | "running";
  battlefield: MissionSession;
  intelTier: 0 | 1 | 2;
}

export interface State extends NetworkProgress<MissionId> {
  fullView: boolean;
  rules: "valley-1";
  // 只在任务成功时推进。执行中的损失留在当前任务内，失败和改选都沿用本关初始编制。
  roster: readonly FrameId[];
  debriefs: Partial<Record<MissionId, Operation>>;
  seed: string;
  operation: Operation | null;
  result: { mission: MissionId; success: boolean; recoveries: number; losses: number; reinforcement?: FrameId; snapshot?: Operation; dismissed?: boolean } | null;
}

export function freshCampaign(seed = "LIGHTNING"): State {
  return { completed: [], failed: [], fullView: false, rules: "valley-1", roster: frameIds, debriefs: {}, seed, operation: null, result: null };
}

export function networkFor(state: NetworkProgress<MissionId>) {
  return fleetNetwork(stages, state, "A", (id) => missionFor(id).type);
}

export function available(state: State, id: MissionId): boolean {
  return !state.operation && playable(networkFor(state).nodes.find((node) => node.id === id));
}

export function enemyFor(state: State) {
  return campaignEffects(state.completed.map((id) => missionFor(id).type));
}

// 预览和正式规划从同一组真实目标生成战场，存档记录本次坐标，避免恢复时漂移。
export function previewOperation(state: State, id: MissionId): Operation {
  const mission = missionFor(id);
  const intelTier = getIntelAccessTier(networkFor(state));
  const finalDefense = mission.type === "FINAL_STRIKE" ? state.completed.map((key) => missionFor(key).type) : undefined;
  const { battlefield, positions } = prepareAirMission(missionSeed(state.seed, id), enemyFor(state), intelTier,
    finalDefense, mission.objectives.map((spec) => spec.id), targetPlacement);
  return {
    mission: id, status: "planning", battlefield: { ...battlefield, terrain: [] }, origin: home, positions, intelTier,
    frames: state.roster.map((id) => ({ ...readyFrame(id), plannedRoute: createFlightPlan(home, undefined, home) })),
    integrity: Object.fromEntries(mission.objectives.map((spec) => [spec.id, spec.integrity])),
    recoveries: 0,
  };
}

export function prepare(state: State, id: MissionId): State {
  if (!available(state, id)) return state;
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
  return Boolean(frame.plannedRoute && hasWaypoint(frame.plannedRoute));
}

export function canDispatch(frame: Frame): boolean {
  return frame.phase === "ready" && !frame.flight && hasRoute(frame);
}

export function dispatchableFrames(op: Operation): Frame[] {
  return clearObjectives(op) ? [] : op.frames.filter(canDispatch);
}

export function fleetAlarm(op: Operation): ThreatStage | undefined {
  let locked = false;
  for (const frame of op.frames) {
    const stage = frame.flight?.engagement.stage;
    if (stage === "MISSILE_INBOUND") return stage;
    if (stage === "LOCKED") locked = true;
  }
  return locked ? "LOCKED" : undefined;
}

export function confirmRoutes(state: State, generate?: typeof terrainFor): State {
  const current = state.operation;
  if (!current) return state;
  const ready = dispatchableFrames(current);
  if (!ready.length) return state;
  // 仅新增待命机的架次，不重建战场、事件或在空航班。
  const frames = current.frames.map((frame) => ready.includes(frame) && frame.plannedRoute
    ? { ...depart(frame, createSortie(frame.plannedRoute, model)), plannedRoute: undefined }
    : frame);
  const field = generate && current.status === "planning" ? markTerrain(current.battlefield) : current.battlefield;
  const started = createGameEvent(field, "MISSION_STARTED", { aircraft: ready.map((frame) => frame.id) });
  return { ...state, operation: { ...current, status: "running", frames,
    battlefield: { ...field, events: appendEvents(field, [started]) } } };
}

export function objectiveView(op: Operation) {
  const specs = missionFor(op.mission).objectives.map((spec, index) => ({ ...spec, point: op.positions[index] }));
  return fleetTargets(specs, (spec) => op.integrity[spec.id]);
}

export function planFor(frame: Frame) {
  return frame.flight?.route ?? frame.plannedRoute ?? createFlightPlan(home, undefined, home);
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

export function editRoute(state: State, frameId: FrameId, action: GameAction): State {
  const op = state.operation;
  const frame = op?.frames.find(({ id }) => id === frameId);
  if (!op || !frame || frame.phase === "lost" || (!frame.flight && clearObjectives(op))) return state;
  const route = planFor(frame);
  const edited = editFlightPlan(route, action, Boolean(frame.flight));
  if (route === edited) return state;
  const frames = op.frames.map((item) => {
    if (item.id !== frameId) return item;
    if (item.flight) return { ...item, flight: { ...item.flight, route: edited } };
    // 主动清空也保存空草稿，避免读档时又从上次航线恢复。
    return { ...item, plannedRoute: edited };
  });
  const events = routeEditEvents(op.battlefield, edited, action, frame.id);
  return { ...state, operation: { ...op, frames, battlefield: { ...op.battlefield, events } } };
}

function clearObjectives(op: Operation): boolean {
  return Object.values(op.integrity).every((integrity) => integrity <= 0);
}

export function endMission(state: State): State {
  const op = state.operation;
  if (op?.status !== "running") return state;
  return { ...state, ...recordOutcome(state, op.mission, false), operation: null, result: null };
}

function finish(state: State, op: Operation, success: boolean): State {
  // 机号参与探测抽签。幸存机（含未出动的待命机）保留原编号，增援按编号填补一个空位。
  const survivors = op.frames.filter(frame => frame.phase !== "lost").map(frame => frame.id);
  const reinforcement = success ? frameIds.find(id => !survivors.includes(id)) : undefined;
  const event = createGameEvent(op.battlefield, success ? "MISSION_SUCCESS" : "MISSION_FAILED");
  const snapshot = { ...op, battlefield: { ...op.battlefield, events: appendEvents(op.battlefield, [event]) } };
  const next = { ...state, ...recordOutcome(state, op.mission, success) };
  const unlocked = success && missionFor(op.mission).type === "INTEL" && hasTotalIntel(getIntelAccessTier(networkFor(next)));
  return {
    ...next,
    roster: success ? frameIds.filter(id => survivors.includes(id) || id === reinforcement) : state.roster,
    operation: null,
    fullView: state.fullView || unlocked,
    debriefs: success ? { ...state.debriefs, [op.mission]: snapshot } : state.debriefs,
    result: {
      mission: op.mission,
      success,
      recoveries: op.recoveries,
      losses: op.frames.length - survivors.length,
      reinforcement,
      snapshot: success ? undefined : snapshot,
    },
  };
}

export function tick(state: State, dt = simulationStepSeconds, generate?: typeof terrainFor): State {
  const current = state.operation;
  if (!current || current.status === "planning") return state;
  const inputs = current.frames.flatMap(frame => frame.flight ? [{ id: frame.id, sortie: frame.flight }] : []);
  const battle = stepFleet(current.battlefield, inputs, objectiveView(current), dt, generate);
  const integrity = { ...current.integrity };
  const events: MissionSession["events"] = [];
  const frames = current.frames.map((frame): Frame => {
    const update = battle.sorties.find(item => item.id === frame.id);
    if (!update) return frame;
    const { target, sortie, lost, recovered } = update;
    if (target) integrity[target.id] = Math.max(0, integrity[target.id] - 1);
    if (!lost && !recovered) {
      const returning = sortie.route.waypoints[sortie.route.activeWaypointIndex]?.kind === "RECOVERY";
      return { ...frame, phase: returning ? "returning" : "outbound", flight: sortie };
    }
    const parked = { ...frame, flight: undefined, parked: sortie.aircraft, lastRoute: sortie.route };
    if (lost) return { ...parked, phase: "lost" };
    events.push(createGameEvent(battle.field, "EXTRACTION", {}, frame.id));
    return { ...parked, phase: "ready", plannedRoute: draftFromRoute(sortie.route, current.origin) };
  });
  const op: Operation = {
    ...current, frames, integrity, recoveries: current.recoveries + events.length,
    battlefield: { ...battle.field, events: appendEvents(battle.field, events) },
  };
  const outcome = f35aMissionOutcome(op.frames, clearObjectives(op));
  return outcome ? finish(state, op, outcome === "SUCCESS") : { ...state, operation: op };
}
