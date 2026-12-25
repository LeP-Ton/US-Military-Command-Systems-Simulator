import { weatherPhase } from "./weatherPhase";
import { inWeather } from "./weatherMosaic";
import { terrainFactor as visibility, type HeightField } from "./terrain";
import { angleDifference, bearingDegrees, type DetectionFactors } from "../../../tactical/src/domain/detectionModel";
import { gameConfig } from "../../../tactical/src/config/gameConfig";
import type { AircraftState, RadarState, WeatherCell } from "../../../tactical/src/domain/types";
import { radarTypeProfiles } from "../../../tactical/src/domain/radarTypes";

/** 仅 Sensor 层可用真实飞机状态，并输出可解释的探测概率因子。 */
export function calculateDetectionFactors(
  radar: RadarState,
  aircraft: AircraftState,
  terrain: HeightField,
  weather: WeatherCell[],
  elapsedMs: number,
): DetectionFactors {
  const distance = Math.hypot(
    aircraft.position.x - radar.position.x,
    aircraft.position.y - radar.position.y,
  );
  const profile = radarTypeProfiles[radar.type];
  const distanceFactor = Math.max(0, 1 - Math.pow(distance / radar.range, 1.7));
  const radarBearing = bearingDegrees(
    radar.position.x,
    radar.position.y,
    aircraft.position.x,
    aircraft.position.y,
  );
  const beamDifference = angleDifference(radar.sweepAngleDegrees, radarBearing);
  const beamFactor = beamDifference <= profile.beamWidthDegrees / 2 ? 1 : 0;

  // 机头/机尾朝向雷达时 RCS 风险低，侧面对雷达时风险高。
  const aircraftToRadar = bearingDegrees(
    aircraft.position.x,
    aircraft.position.y,
    radar.position.x,
    radar.position.y,
  );
  const aspectDifference = angleDifference(aircraft.headingDegrees, aircraftToRadar);
  const sideExposure = Math.sin((aspectDifference * Math.PI) / 180) ** 2;
  const aspectFactor = 0.38 + sideExposure * 0.92;
  const terrainFactor = visibility(terrain, radar.position, aircraft.position);
  const weatherFactor = weather
    .filter((zone) => inWeather(aircraft.position, zone, terrain, elapsedMs))
    .reduce((factor, zone) => factor * weatherPhase(zone, elapsedMs).detection, 1);
  const probability = Math.min(
    0.95,
    gameConfig.radar.baseDetectionProbability * profile.detectionProbabilityMultiplier
      * distanceFactor * aspectFactor * terrainFactor * weatherFactor * beamFactor,
  );

  return { distance: distanceFactor, aspect: aspectFactor, terrain: terrainFactor, weather: weatherFactor, beam: beamFactor, probability };
}
