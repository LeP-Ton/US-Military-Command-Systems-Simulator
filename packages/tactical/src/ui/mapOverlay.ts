import type { AircraftState, ExtractionArea, MissionTarget, Vector2 } from "../domain/types";

export interface MapBase {
  id: string;
  label: string;
  area: ExtractionArea;
  available: boolean;
}

export type FleetModel = "F-35A" | "F-35B";

export interface MapOverlay {
  aircraftLabel: FleetModel;
  /** 舰艏相对正北的顺时针弧度。 */
  carrierHeading?: number;
  patrol?: readonly Vector2[];
  baseLabel: string;
  selectedAircraftId: string;
  aircraft: readonly { id: string; state: AircraftState; active: boolean }[];
  targets: readonly (MissionTarget & { label: string })[];
  bases: readonly MapBase[];
  supplyLines?: readonly { from: Vector2; to: Vector2 }[];
}
