interface AircraftProfile {
  /** 晴空巡航速度（u/s）与满油航程（u）。 */
  cruiseSpeed: number;
  maxRange: number;
  /** 仅修正单次发现概率，不改变接触置信度。 */
  radarDetectionMultiplier: number;
  maxPayload: number;
}

export const aircraftProfiles = {
  "F-117": { cruiseSpeed: 3.6, maxRange: 2000, radarDetectionMultiplier: 1, maxPayload: 1 },
  "F-35A": { cruiseSpeed: 4.5, maxRange: 2600, radarDetectionMultiplier: 0.9, maxPayload: 2 },
  "F-35B": { cruiseSpeed: 4.3, maxRange: 2000, radarDetectionMultiplier: 1, maxPayload: 1 },
} as const satisfies Record<string, AircraftProfile>;

export type AircraftModel = keyof typeof aircraftProfiles;
