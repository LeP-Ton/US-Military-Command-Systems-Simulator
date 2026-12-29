import { gameConfig } from "../../../tactical/src/config/gameConfig";
import { advanceCommander } from "../../../tactical/src/domain/airDefenseCommander";
import { advanceAwareness, awarenessStage } from "../../../tactical/src/domain/awarenessSystem";
import { advanceBeliefMap } from "../../../tactical/src/domain/beliefMap";
import { advanceRadarOperators } from "../../../tactical/src/domain/radarOperatorAI";
import { advanceRadarTracks, type RadarTrack } from "./radarSensor";
import type { AircraftState, MissionSession, RouteState } from "../../../tactical/src/domain/types";
import { advanceWeather } from "../../../tactical/src/domain/weatherSystem";
import { aircraftProfiles, type AircraftModel } from "../../../tactical/src/config/aircraftProfiles";
import { advanceAutopilot } from "../../../tactical/src/domain/autopilot";
import { terrainFor, type HeightField } from "./terrain";
import { mosaicSpeedFactor } from "./weatherMosaic";

// 二代在过渡期使用连续速度倍率，沿用公共自动驾驶与按真实距离扣油的规则。
export function advanceFlight(
  aircraft: AircraftState, route: RouteState, mission: Pick<MissionSession, "weather" | "seed" | "elapsedMs">,
  dt: number, model: AircraftModel, surface?: HeightField,
) {
  const factor = mosaicSpeedFactor(aircraft.position, mission.weather, surface ?? terrainFor(mission.seed, model), mission.elapsedMs);
  const speed = aircraftProfiles[model].cruiseSpeed * factor;
  const result = advanceAutopilot({ ...aircraft, speed }, route, Math.min(dt, aircraft.fuelRemaining / speed));
  return {
    ...result,
    aircraft: { ...result.aircraft, fuelRemaining: Math.max(0, aircraft.fuelRemaining - result.distanceTraveled) },
  };
}

/** 每拍只推进一份雷达与指挥官状态；每部雷达在同一次扫描中观察在空机群。 */
export function advanceBattlefield(
  mission: MissionSession,
  tracks: readonly RadarTrack[],
  attacks: number,
  deltaSeconds: number,
  surface?: HeightField,
) {
  const elapsedMs = mission.elapsedMs + deltaSeconds * 1000;
  const weather = advanceWeather(mission.weather, elapsedMs);
  const sensor = advanceRadarTracks(
    mission.seed, mission.radars, tracks, weather, elapsedMs, deltaSeconds, mission.radarScanRateModifier, surface,
  );
  const radarContacts = [
    ...mission.radarContacts.filter((contact) => elapsedMs - contact.timestamp <= gameConfig.radar.contactLifetimeMs),
    ...sensor.contacts,
  ];
  const beliefMap = advanceBeliefMap(mission.beliefMap, sensor.contacts, elapsedMs, deltaSeconds);
  const detected = advanceAwareness(mission.awareness, sensor.contacts, deltaSeconds);
  const value = attacks > 0 ? Math.min(100, detected.value + attacks * gameConfig.mission.attackAwarenessGain) : detected.value;
  const awareness = { value, stage: awarenessStage(value) };
  const commander = advanceCommander(
    mission.commander, awareness, beliefMap, sensor.radars, elapsedMs, deltaSeconds, mission.commanderCoordinationModifier,
  );
  const operator = advanceRadarOperators(
    commander.radars, radarContacts, elapsedMs, deltaSeconds, mission.commanderCoordinationModifier,
  );
  return {
    mission: {
      ...mission, elapsedMs, weather, radarContacts, beliefMap, awareness, radars: operator.radars, commander: commander.commander,
    },
    contacts: sensor.contacts,
    operatorChanges: operator.changes,
    commanderOrderChanged: commander.orderChanged,
  };
}
