import {
  aircraftProfiles, createFlightPlan, createFleetBattlefield, createSortie, getIntelAccessTier, hasTotalIntel, legacyPosition,
  radarReportsForTier, restoreAircraft, restoreProgress, restoreSortie, sectorPoint, supportsSaveVersion, syncMissionEvents,
  type MissionSession, type RouteState, type Stages, type Vector2,
} from "@usaf/tactical";
import { deckIds, draftFromRoute, freshCampaign, missionFor, missions, model, networkFor, stages,
  type Frame, type MissionId, type Operation, type State } from "./game";

// 历史任务使用固定部署。只在缺少本次部署快照时使用，不能把飞行中的玩家迁到新地图。
const previousStages = [
  ["survey", "turnaround"],
  ["fusion", "hangar"],
  ["service", "crew", "relay"],
  ["payload", "screen"],
  ["final"],
] as const satisfies Stages<string>;
const fiveStages = [
  ["survey", "turnaround"],
  ["service", "relay"],
  ["fusion", "crew", "hangar"],
  ["payload", "screen"],
  ["final"],
] as const satisfies Stages<string>;

const oldPositions: Record<string, Vector2> = {
  S1: sectorPoint(53, 32),
  S2: sectorPoint(76, 64),
  T1: sectorPoint(48, 34),
  T2: sectorPoint(68, 69),
  V1: sectorPoint(58, 27),
  V2: sectorPoint(82, 50),
  H1: sectorPoint(64, 43),
  H2: sectorPoint(79, 72),
  L1: sectorPoint(46, 42),
  L2: sectorPoint(71, 68),
  C1: sectorPoint(32, 47),
  C2: sectorPoint(52, 61),
  C3: sectorPoint(65, 76),
  D1: sectorPoint(56, 26),
  D2: sectorPoint(75, 68),
  P1: sectorPoint(46, 29),
  P2: sectorPoint(83, 52),
  P3: sectorPoint(58, 77),
  J1: sectorPoint(48, 41),
  J2: sectorPoint(64, 72),
  F1: sectorPoint(57, 25),
  F2: sectorPoint(81, 42),
  F3: sectorPoint(65, 77),
};

type SavedFrame = Omit<Frame, "phase"> & {
  phase: Frame["phase"] | "waiting" | "servicing";
  plan?: { route: RouteState };
  target?: string;
  secondary?: string;
  lastFired?: boolean;
  leg?: Parameters<typeof legacyPosition>[0];
};

function restoreFrame(frame: SavedFrame, origin: Vector2, field: MissionSession): Frame {
  const { id, leg, lastRoute, sorties } = frame;
  const parked = frame.parked && restoreAircraft(frame.parked, model, frame.lastFired ?? true);
  const phase = frame.phase === "waiting" || frame.phase === "servicing" ? "ready" : frame.phase;
  let flight = frame.flight && restoreSortie(frame.flight, model);
  if (leg) {
    const target = phase === "outbound" ? sectorPoint(leg.to.x, leg.to.y) : undefined;
    flight = createSortie(createFlightPlan(legacyPosition(leg), target, origin), model);
    flight.aircraft.payloadRemaining = target ? 1 : 0;
    flight.elapsedMs = undefined;
  } else if (flight && frame.flight?.aircraft.payloadRemaining !== undefined && !frame.flight.attackedTargetIds) {
    // 双弹原型在命中后移除已执行的指令。即使攻击事件已被截断，也只允许执行剩余指令。
    flight.legacyTargetIds = phase === "outbound"
      ? [frame.target, frame.secondary].filter((value): value is string => Boolean(value)) : [];
    const used = aircraftProfiles[model].maxPayload - flight.aircraft.payloadRemaining;
    if (used > 0) {
      flight.attackedTargetIds = field.events.filter((event) => event.source === id && event.type === "ATTACK")
        .map((event) => event.data.targetId).filter((key): key is string => typeof key === "string").slice(-used);
    }
  }
  const route = frame.plannedRoute ?? frame.plan?.route ?? lastRoute;
  const plannedRoute = phase !== "ready" ? undefined : route
    ? draftFromRoute(route, origin)
    : createFlightPlan(origin, undefined, origin);
  return { id, phase, parked, flight, sorties, lastRoute, plannedRoute };
}

export function restoreCampaign(value: unknown, version: number, carrier = false): State | undefined {
  if (!value || typeof value !== "object" || !supportsSaveVersion(version)) return;
  const saved = value as State & { quality?: number };
  const valid = (id: string) => missions.some((mission) => mission.id === id);
  if (!Array.isArray(saved.completed) || !saved.completed.every(valid) || typeof saved.seed !== "string" ||
    (saved.operation && (!valid(saved.operation.mission) || !Array.isArray(saved.operation.frames)))) return;
  if (Boolean(saved.carrier) !== carrier) return;
  // 舰载存档从独立键开始，不走 F-35A 历史坐标与双弹兼容逻辑。
  if (carrier) {
    if (!saved.debriefs || !Array.isArray(saved.failed) || saved.effectVersion !== 2) return;
    const op = saved.operation;
    if (op) {
      if (op.frames.length !== deckIds.length || op.frames.some((frame, i) => frame?.id !== deckIds[i])
        || !op.battlefield?.seed || !op.positions?.length) return;
      syncMissionEvents(op.battlefield);
    }
    return { ...saved, fullView: !!op && hasTotalIntel(op.intelTier) && saved.fullView };
  }
  const hasHistory = saved.completed.length || saved.failed?.length || saved.operation || saved.result;
  const legacy = saved.effectVersion !== 2 && hasHistory;
  const layers = legacy ? (saved.effectVersion ? fiveStages : previousStages) : stages;
  const progress = restoreProgress<MissionId>(layers, saved, saved.operation?.mission);
  const state: State = { ...freshCampaign(saved.seed), ...progress,
    legacyStages: progress.legacyStages ?? (legacy ? layers : undefined) };
  const tier = getIntelAccessTier(networkFor(state));
  state.fullView = hasTotalIntel(tier) && (saved.fullView ?? true);

  function restoreOperation(op: Operation): Operation {
    const origin = op.origin ?? sectorPoint(15, 73);
    const positions = op.positions ?? missionFor(op.mission).objectives.map(({ id }) => oldPositions[id]);
    const field = op.battlefield ?? createFleetBattlefield([saved.seed, "A", op.mission].join(":"));
    syncMissionEvents(field);
    const battlefield = saved.quality === undefined ? field
      : { ...field, radarIntel: radarReportsForTier(field.seed, field.radars, tier) };
    return {
      mission: op.mission, positions, origin, battlefield, intelTier: op.intelTier ?? tier,
      status: op.status === "planning" ? "planning" : "running",
      frames: op.frames.map((frame) => restoreFrame(frame, origin, field)),
      integrity: op.integrity, recoveries: op.recoveries ?? 0,
    };
  }
  if (saved.operation) state.operation = restoreOperation(saved.operation);
  for (const id of state.completed) {
    const snapshot = saved.debriefs?.[id];
    if (snapshot?.mission === id) state.debriefs[id] = restoreOperation(snapshot);
  }
  if (saved.result && valid(saved.result.mission)) {
    const { snapshot, ...result } = saved.result;
    state.result = result;
    if (snapshot) {
      if (result.success) state.debriefs[result.mission] = restoreOperation(snapshot);
      else state.result.snapshot = restoreOperation(snapshot);
    }
  }
  return state;
}
