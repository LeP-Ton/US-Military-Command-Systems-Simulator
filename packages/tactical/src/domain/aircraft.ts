import { aircraftProfiles, type AircraftModel } from "../config/aircraftProfiles";
import type { AircraftState, Vector2 } from "./types";

export function createAircraft(model: AircraftModel, position: Vector2): AircraftState {
  const profile = aircraftProfiles[model];
  return {
    model, position: { ...position }, headingDegrees: 0, speed: profile.cruiseSpeed,
    fuelRemaining: profile.maxRange, fuelCapacity: profile.maxRange, payloadRemaining: profile.maxPayload,
  };
}

/** 旧存档每架次只能攻击一次。已投弹者不补发，已在空飞机沿用原航程和余量。 */
export function restoreAircraft(aircraft: AircraftState, model: AircraftModel, fired: boolean): AircraftState {
  const { maxPayload } = aircraftProfiles[model];
  return {
    ...aircraft, model,
    payloadRemaining: aircraft.payloadRemaining ?? (fired ? 0 : maxPayload),
  };
}
