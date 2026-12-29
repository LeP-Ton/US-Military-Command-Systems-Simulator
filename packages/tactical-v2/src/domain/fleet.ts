import { appendEvents, createGameEvent, type MissionSession, type MissionTarget, type Sortie } from "@usaf/tactical";
import { canStrike } from "../../../tactical/src/domain/missionRules";
import { advanceEngagement } from "../../../tactical/src/domain/engagementSystem";
import { missionTerrain, type terrainFor } from "./terrain";
import { advanceBattlefield, advanceFlight } from "./battlefield";

interface Flight { id: string; sortie: Sortie }

/** 多机各自推进，所有在空架次共用一次战场扫描。 */
export function stepFleet(field: MissionSession, inputs: readonly Flight[], targets: readonly MissionTarget[], dt: number, generate?: typeof terrainFor) {
  const model = "F-35A";
  const surface = missionTerrain(field, model, generate);
  const motions = inputs.map((input) => {
    const { aircraft, route } = advanceFlight(input.sortie.aircraft, input.sortie.route, field, dt, model, surface);
    const target = targets.find(item => !input.sortie.attackedTargetIds.includes(item.id) && canStrike(aircraft, item));
    const elapsedMs = (input.sortie.elapsedMs ?? 0) + dt * 1000;
    return { ...input, sortie: { ...input.sortie, aircraft, route, elapsedMs }, target, hit: Boolean(target) };
  });
  const battlefield = advanceBattlefield(
    field, motions.map(({ id, sortie }) => ({ aircraft: sortie.aircraft, aircraftId: id, model })),
    motions.filter((motion) => motion.hit).length, dt, surface,
  );
  const events: MissionSession["events"] = [];
  const event = (type: MissionSession["events"][number]["type"], aircraftId: string, data = {}) => {
    events.push(createGameEvent(battlefield.mission, type, data, aircraftId));
  };
  const sorties = motions.map((motion) => {
    const { id, sortie, hit, target } = motion;
    const evidence = battlefield.contacts.filter(({ aircraftId }) => aircraftId === id);
    const engagement = advanceEngagement(sortie.engagement, evidence, dt, field.commanderCoordinationModifier);
    const atRecovery = Boolean(sortie.route.waypoints.at(-1)?.kind === "RECOVERY" &&
      sortie.route.activeWaypointIndex === sortie.route.waypoints.length);
    const exhausted = sortie.aircraft.fuelRemaining <= 0 && !atRecovery;
    if (hit) event("ATTACK", id, { targetId: target?.id });
    if (engagement.state.stage !== sortie.engagement.stage) event("THREAT_STAGE_CHANGED", id, { to: engagement.state.stage });
    if (engagement.missileLaunched) event("MISSILE_LAUNCHED", id);
    if (engagement.missileDefeated) event("MISSILE_DEFEATED", id);
    if (engagement.aircraftHit) event("AIRCRAFT_DESTROYED", id);
    if (exhausted) event("FUEL_EXHAUSTED", id);
    return {
      ...motion, recovered: atRecovery && !engagement.aircraftHit, lost: exhausted || engagement.aircraftHit,
      sortie: {
        ...sortie, engagement: engagement.state,
        ...(hit && target ? {
          aircraft: { ...sortie.aircraft, payloadRemaining: sortie.aircraft.payloadRemaining - 1 },
          attackedTargetIds: [...sortie.attackedTargetIds, target.id],
        } : {}),
      },
    };
  });
  return {
    field: { ...battlefield.mission, events: appendEvents(field, events) },
    sorties,
  };
}
