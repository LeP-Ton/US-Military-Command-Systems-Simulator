import type { AircraftModel } from "../../../tactical/src/config/aircraftProfiles";
import type { MissionSession, Vector2 } from "../../../tactical/src/domain/types";
import { landscape } from "../geography/landscape";
import { legacyStep, terrainFor, type HeightField, type TerrainVersion } from "../geography/classic";
import { smooth } from "../geography/terrainMath";

export { terrainFor, type HeightField, type TerrainVersion };

// 两代首飞时固定地表。已推进的无版本存档和复盘继续使用原四公里地表。
type TerrainMission = Pick<MissionSession, "seed" | "elapsedMs" | "coastLayout" | "coastVersion"> & { terrainVersion?: TerrainVersion };
export function missionTerrain(mission: TerrainMission, model: AircraftModel = "F-117") {
  const version = mission.terrainVersion;
  if (version === "km-1" || version === "km-2") return landscape(mission.seed, model, version, mission.coastLayout, mission.coastVersion ?? 1);
  return mission.elapsedMs === 0 ? landscape(mission.seed, model, undefined, mission.coastLayout, mission.coastVersion ?? 1) : terrainFor(mission.seed, model);
}

export function markTerrain<T extends object>(mission: T) {
  return { ...mission, terrainVersion: "km-2" as const };
}

// 游戏内相对高度。固定离地飞行，沿视线只取最强阻挡，避免多个采样点重复衰减。
export function terrainFactor(field: HeightField, site: Vector2, plane: Vector2): number {
  const dx = plane.x - site.x, dy = plane.y - site.y;
  const count = Math.ceil(Math.hypot(dx, dy) / (field.sampleStep ?? legacyStep));
  const start = field.elevation(site.x, site.y) + 3;
  const rise = field.elevation(plane.x, plane.y) + 7 - start;
  let blocked = 0;
  for (let i = 1; i < count; i++) {
    const t = i / count;
    const clearance = field.elevation(site.x + dx * t, site.y + dy * t) - start - rise * t;
    if (clearance >= 10) return .30;
    blocked = Math.max(blocked, clearance);
  }
  return 1 - .70 * smooth(blocked / 10);
}

export interface Landmark extends Vector2 { id: string }
const peaks = new WeakMap<HeightField, Landmark[]>();

// 选取彼此分离的局部高点，方便在面板上定位。高点本身不提供固定加成。
export function landmarks(field: HeightField) {
  const saved = peaks.get(field);
  if (saved) return saved;
  const candidates = [];
  for (let y = 60; y <= 940; y += 12) {
    for (let x = 60; x <= 940; x += 12) {
      const z = field.elevation(x, y);
      if (z > Math.max(field.elevation(x - 12, y), field.elevation(x + 12, y),
        field.elevation(x, y - 12), field.elevation(x, y + 12))) candidates.push({ x, y, z });
    }
  }
  const result: Landmark[] = [];
  for (const { x, y } of candidates.sort((a, b) => b.z - a.z)) {
    if (result.every(p => Math.hypot(p.x - x, p.y - y) > 230)) {
      result.push({ id: "H-0" + (result.length + 1), x, y });
    }
    if (result.length === 3) break;
  }
  peaks.set(field, result);
  return result;
}
