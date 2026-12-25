import { aircraftProfiles, type AircraftModel } from "../config/aircraftProfiles";
import type { AircraftState, Vector2 } from "./types";

export function createAircraft(model: AircraftModel, position: Vector2): AircraftState {
  const { cruiseSpeed, maxRange, maxPayload } = aircraftProfiles[model];
  return {
    position: { ...position }, headingDegrees: 0, speed: cruiseSpeed,
    fuelRemaining: maxRange, fuelCapacity: maxRange, payloadRemaining: maxPayload,
  };
}

/** 旧主线每架次只有一枚。仅在下一架次使用新上限，不给在空飞机补弹或加油。 */
export function restoreAircraft(saved: AircraftState, model: AircraftModel, released: boolean): AircraftState {
  const { model: _legacyModel, ...aircraft } = saved as AircraftState & { model?: string };
  const remaining = Number.isInteger(aircraft.payloadRemaining) ? aircraft.payloadRemaining : released ? 0 : 1;
  return { ...aircraft, payloadRemaining: Math.max(0, Math.min(aircraftProfiles[model].maxPayload, remaining)) };
}
