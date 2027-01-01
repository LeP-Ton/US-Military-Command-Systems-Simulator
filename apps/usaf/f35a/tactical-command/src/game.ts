import { coastMap, type CoastMap } from "@usaf/sim-core";
import { advanceFleet, coastalPlacement, f35aMissionOutcome, fleetNetwork, fleetTargets, launchPlanned, moveDeck, readyFrame, recoverFrame, type FlightFrame } from "@usaf/fleet";
import {
  appendEvents, routeEditEvents, campaignEffects, createFlightPlan, createGameEvent, editFlightPlan,
  getIntelAccessTier, hasTotalIntel, playable, prepareAirMission, recordOutcome, simulationStepSeconds,
} from "@usaf/tactical";
import type { NetworkProgress, GameAction, MissionSession, RouteState, ThreatStage, Vector2 } from "@usaf/tactical";
import { deckIds, frameIds, home, missionFor, missionSeed, model, stages, targetPlacement, type FrameId, type MissionId } from "./missions";
export * from "./missions";

export { carrierAt, draftFromRoute } from "@usaf/fleet";
export type Frame = FlightFrame<FrameId>;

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
  effectVersion: 2;
  carrier?: boolean;
  debriefs: Partial<Record<MissionId, Operation>>;
  seed: string;
  operation: Operation | null;
  result: { mission: MissionId; success: boolean; recoveries: number; losses: number; snapshot?: Operation; dismissed?: boolean } | null;
}

export function freshCampaign(seed = "LIGHTNING", carrier = false): State {
  return { carrier, completed: [], failed: [], fullView: false, effectVersion: 2, debriefs: {}, seed, operation: null, result: null };
}

export function networkFor(state: NetworkProgress<MissionId> & Pick<State, "carrier">) {
  return fleetNetwork(stages, state, state.carrier ? "B" : "A", (id) => missionFor(id).type);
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
  const seed = missionSeed(state.seed, id);
  const placement = state.carrier ? coastalPlacement(seed) : targetPlacement;
  const origin = placement.base;
  const { battlefield, positions } = prepareAirMission(seed, enemyFor(state), intelTier,
    finalDefense, mission.objectives.map((spec) => spec.id), placement);
  if ("layout" in placement) {
    battlefield.coastLayout = placement.layout;
    battlefield.coastVersion = placement.coastVersion;
  }
  if (battlefield.coastLayout) {
    const map = coastMap(battlefield.seed, battlefield.coastLayout);
    battlefield.terrain = inlandTerrain(battlefield.terrain, map);
  }
  return {
    mission: id, status: "planning", battlefield, origin, positions, intelTier,
    frames: (state.carrier ? deckIds : frameIds).map((id) => ({ ...readyFrame(id), plannedRoute: createFlightPlan(origin, undefined, origin) })),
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

export function confirmRoutes(state: State): State {
  const current = state.operation;
  if (!current) return state;
  const ready = dispatchableFrames(current);
  if (!ready.length) return state;
  // 仅新增待命机的架次，不重建战场、事件或在空航班。
  const frames = launchPlanned(current.frames, ready, !!state.carrier);
  const field = current.battlefield;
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
  const event = createGameEvent(op.battlefield, success ? "MISSION_SUCCESS" : "MISSION_FAILED");
  const snapshot = { ...op, battlefield: { ...op.battlefield, events: appendEvents(op.battlefield, [event]) } };
  const next = { ...state, ...recordOutcome(state, op.mission, success) };
  const unlocked = success && missionFor(op.mission).type === "INTEL" && hasTotalIntel(getIntelAccessTier(networkFor(next)));
  return {
    ...next,
    operation: null,
    fullView: state.fullView || unlocked,
    debriefs: success ? { ...state.debriefs, [op.mission]: snapshot } : state.debriefs,
    result: {
      mission: op.mission,
      success,
      recoveries: op.recoveries,
      losses: op.frames.filter((frame) => frame.phase === "lost").length,
      snapshot: success ? undefined : snapshot,
    },
  };
}

export function tick(state: State, dt = simulationStepSeconds): State {
  const opBefore = state.operation;
  if (!opBefore || opBefore.status === "planning") return state;
  const current = state.carrier ? { ...opBefore, ...moveDeck(opBefore, dt) } : opBefore;
  const battle = advanceFleet({
    model: state.carrier ? "F-35B" : model, field: current.battlefield, frames: current.frames, targets: objectiveView(current),
    integrity: current.integrity, dt,
    assignment: (frame) => frame.flight && { sortie: frame.flight, attackAlongRoute: true },
    updateFlight: (frame, flight) => ({ ...frame, flight,
      phase: flight.route.waypoints[flight.route.activeWaypointIndex]?.kind === "RECOVERY" ? "returning" : "outbound" }),
    land: (_, landed, sortie) => recoverFrame(landed, sortie, current.origin),
  });
  const op: Operation = {
    ...current, battlefield: battle.field, integrity: battle.integrity,
    frames: battle.frames, recoveries: current.recoveries + battle.landings.length,
  };
  if (battle.landings.length) {
    const events = battle.landings.map((frame) => createGameEvent(op.battlefield, "EXTRACTION", {}, frame.id));
    op.battlefield = { ...op.battlefield, events: appendEvents(op.battlefield, events) };
  }
  const outcome = f35aMissionOutcome(op.frames, clearObjectives(op));
  return outcome ? finish(state, op, outcome === "SUCCESS") : { ...state, operation: op };
}

// 一代遮蔽按整块矩形判定。优先保留原大小和位置，狭小岛屿上按比例缩小。
function inlandTerrain(zones: MissionSession["terrain"], map: CoastMap) {
  const result: MissionSession["terrain"] = [];
  for (const zone of zones) {
    for (const scale of [1, .8, .6, .4]) {
      const width = zone.width * scale, height = zone.height * scale;
      let best = Infinity, chosen: typeof zone | undefined;
      for (let x = 12; x + width < 990; x += 20) for (let y = 12; y + height < 990; y += 20) {
        const cost = (x - zone.x) ** 2 + (y - zone.y) ** 2;
        if (cost >= best || map.distance(x + width / 2, y + height / 2) < Math.min(width, height) / 2) continue;
        if (result.some(r => x < r.x + r.width && x + width > r.x && y < r.y + r.height && y + height > r.y)) continue;
        let valid = true;
        for (let i = 0; valid && i <= 20; i++) for (let j = 0; j <= 16; j++) {
          if (map.distance(x + i * width / 20, y + j * height / 16) < 14) { valid = false; break; }
        }
        if (valid) { best = cost; chosen = { ...zone, x, y, width, height }; }
      }
      if (chosen) { result.push(chosen); break; }
    }
  }
  return result;
}
