export interface AircraftProfile {
  /** 晴空巡航速度，单位 u/s。 */
  cruiseSpeed: number;
  /** 满油航程，单位 u。 */
  maxRange: number;
  /** 机型对单次探测概率的修正，独立于朝向和扫描频率。 */
  detectability: number;
  /** 每架次可执行的攻击次数。 */
  maxPayload: number;
}

export const aircraftProfiles = {
  F117: { cruiseSpeed: 3.6, maxRange: 2000, detectability: 1, maxPayload: 1 },
  F35A: { cruiseSpeed: 4, maxRange: 2600, detectability: 1, maxPayload: 2 },
  F35B: { cruiseSpeed: 4, maxRange: 1950, detectability: 1, maxPayload: 1 },
} as const satisfies Record<string, AircraftProfile>;

export type AircraftModel = keyof typeof aircraftProfiles;
