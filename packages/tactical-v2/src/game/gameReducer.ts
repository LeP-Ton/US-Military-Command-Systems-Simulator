import { gameReducer as campaignCommand, type GameAction } from "../../../tactical/src/game/gameReducer";
import type { MissionSession, RunState } from "../../../tactical/src/domain/types";
import { markTerrain, missionTerrain, type terrainFor } from "../domain/terrain";
import { advanceBattlefield, advanceFlight } from "../domain/battlefield";
import { appendEvents, createGameEvent, createRun as baseRun } from "../../../tactical/src/domain/factories";
import { canAttackTarget, isInsideExtraction } from "../../../tactical/src/domain/missionRules";
import { getIntelAccessTier } from "../../../tactical/src/domain/intelAccess";
import { advanceEngagement } from "../../../tactical/src/domain/engagementSystem";

export type { GameAction };

// 复用战役生成序列，保留天气、目标和雷达部署，只移除第一代矩形地形。
function withoutZones(state: RunState): RunState {
  const mission = state.currentMission;
  return mission?.terrain.length ? { ...state, currentMission: { ...mission, terrain: [] } } : state;
}

export function createRun(seed?: string): RunState {
  return withoutZones(baseRun(seed));
}

export function gameReducer(state: RunState, action: GameAction, generate?: typeof terrainFor): RunState {
  // 战役结算、编辑与起飞命令跨代共用。模拟推进由二代单独接管。
  if (action.type !== "TICK") {
    const next = withoutZones(campaignCommand(state, action));
    if (generate && action.type === "START" && state.currentMission?.status === "PLANNING" && next.currentMission?.status === "RUNNING") {
      return { ...next, currentMission: markTerrain(next.currentMission) };
    }
    return next;
  }
  const mission = state.currentMission;
  if (!mission) return state;
  if (mission.status !== "RUNNING") return state;
  const surface = missionTerrain(mission, "F-117", generate);
  const result = advanceFlight(mission.aircraft, mission.route, mission, action.deltaSeconds, "F-117", surface);
  const aircraft = result.aircraft;
  const autoAttack = canAttackTarget({ ...mission, aircraft });
  const target = autoAttack ? { ...mission.target, destroyed: true } : mission.target;
  const battlefield = advanceBattlefield(mission, [{ aircraft }], Number(autoAttack), action.deltaSeconds, surface);
  const { elapsedMs: nextTimestamp, awareness, commander } = battlefield.mission;
  const reachedEvents = result.reachedWaypointIds.map((waypointId) =>
    createGameEvent(mission, "WAYPOINT_REACHED", { waypointId }),
  );
  const completionEvents = result.routeCompleted
    ? [createGameEvent(mission, "ROUTE_COMPLETED")]
    : [];
  const contactEvents = battlefield.contacts.map((contact) =>
    ({
      ...createGameEvent(
        mission,
        "RADAR_CONTACT",
        { radarId: contact.radarId, confidence: contact.confidence, errorRadius: contact.errorRadius },
        contact.radarId,
      ),
      timestamp: nextTimestamp,
    }),
  );
  const engagementResult = advanceEngagement(mission.engagement, battlefield.contacts, action.deltaSeconds, mission.commanderCoordinationModifier);
  const modeEvents = battlefield.operatorChanges.map((change) => ({
    ...createGameEvent(
      mission,
      "RADAR_MODE_CHANGED",
      { from: change.from, to: change.to, scores: change.scores },
      change.radarId,
    ),
    timestamp: nextTimestamp,
  }));
  const awarenessEvents = awareness.stage !== mission.awareness.stage
    ? [{
      ...createGameEvent(
        mission,
        "AWARENESS_STAGE_CHANGED",
        { from: mission.awareness.stage, to: awareness.stage, value: awareness.value },
        "AWARENESS_SYSTEM",
      ),
      timestamp: nextTimestamp,
    }]
    : [];
  const commanderEvents = battlefield.commanderOrderChanged
    ? [{
      ...createGameEvent(
        mission,
        "COMMANDER_ORDER",
        { intent: commander.intent, scores: commander.utilityScores },
        "AIR_DEFENSE_COMMANDER",
      ),
      timestamp: nextTimestamp,
    }]
    : [];
  const attackEvents = autoAttack
    ? [{
      ...createGameEvent(
        mission,
        "ATTACK",
        { targetId: mission.target.id, position: mission.target.position, automatic: true },
        "F-117",
      ),
      timestamp: nextTimestamp,
    }]
    : [];
  const threatEvents = engagementResult.state.stage !== mission.engagement.stage
    ? [{
      ...createGameEvent(
        mission,
        "THREAT_STAGE_CHANGED",
        { from: mission.engagement.stage, to: engagementResult.state.stage },
        "THREAT_SYSTEM",
      ),
      timestamp: nextTimestamp,
    }]
    : [];
  const engagementEvents = [
    ...(engagementResult.missileLaunched
      ? [{ ...createGameEvent(mission, "MISSILE_LAUNCHED", {}, "AIR_DEFENSE_NETWORK"), timestamp: nextTimestamp }]
      : []),
    ...(engagementResult.missileDefeated
      ? [{ ...createGameEvent(mission, "MISSILE_DEFEATED", {}, "F-117"), timestamp: nextTimestamp }]
      : []),
    ...(engagementResult.aircraftHit
      ? [{ ...createGameEvent(mission, "AIRCRAFT_DESTROYED", {}, "AIR_DEFENSE_NETWORK"), timestamp: nextTimestamp }]
      : []),
  ];
  const aircraftDestroyed = engagementResult.aircraftHit;
  const extracted = target.destroyed
    && isInsideExtraction(aircraft.position, mission.extractionArea);
  const fuelExhausted = aircraft.fuelRemaining <= 0 && !extracted;
  const terminalStatus = aircraftDestroyed
    ? "FAILED"
    : extracted
      ? "SUCCESS"
      : fuelExhausted || result.routeCompleted ? "FAILED" : mission.status;
  const resultEvents = aircraftDestroyed
    ? [{
      ...createGameEvent(mission, "MISSION_FAILED", { reason: "AIRCRAFT_DESTROYED" }, "AIR_DEFENSE_NETWORK"),
      timestamp: nextTimestamp,
    }]
    : extracted
      ? [
        { ...createGameEvent(mission, "EXTRACTION", {}, "F-117"), timestamp: nextTimestamp },
        { ...createGameEvent(mission, "MISSION_SUCCESS"), timestamp: nextTimestamp },
      ]
      : fuelExhausted
      ? [
        { ...createGameEvent(mission, "FUEL_EXHAUSTED", {}, "F-117"), timestamp: nextTimestamp },
        { ...createGameEvent(mission, "MISSION_FAILED", { reason: "FUEL_EXHAUSTED" }, "F-117"), timestamp: nextTimestamp },
      ]
      : result.routeCompleted
      ? [{
        ...createGameEvent(
          mission,
          "MISSION_FAILED",
          { reason: target.destroyed ? "MISSED_EXTRACTION" : "TARGET_NOT_DESTROYED" },
        ),
        timestamp: nextTimestamp,
      }]
      : [];
  const tickEvents = [
    ...reachedEvents,
    ...contactEvents,
    ...awarenessEvents,
    ...commanderEvents,
    ...modeEvents,
    ...attackEvents,
    ...threatEvents,
    ...engagementEvents,
    ...completionEvents,
    ...resultEvents,
  ];
  const nextMission: MissionSession = {
    ...battlefield.mission,
    status: terminalStatus,
    aircraft: autoAttack ? { ...aircraft, payloadRemaining: aircraft.payloadRemaining - 1 } : aircraft,
    route: result.route,
    target,
    engagement: engagementResult.state,
    events: appendEvents(mission, tickEvents),
  };
  const currentNodeId = state.campaign.currentNodeId;
  const shouldCaptureDebrief = terminalStatus === "SUCCESS"
    && Boolean(currentNodeId)
    && !state.missionDebriefs[currentNodeId!];
  return {
    ...state,
    status: state.status,
    currentMission: nextMission,
    missionDebriefs: shouldCaptureDebrief
      ? {
        ...state.missionDebriefs,
        [currentNodeId!]: {
          nodeId: currentNodeId!,
          completedAt: nextTimestamp,
          intelAccessTier: getIntelAccessTier(state.campaign),
          mission: structuredClone(nextMission),
        },
      }
      : state.missionDebriefs,
  };
}
