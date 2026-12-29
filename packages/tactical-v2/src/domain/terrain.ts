import type { AircraftModel } from "../../../tactical/src/config/aircraftProfiles";
import { SeededRandom, type Caption } from "@usaf/sim-core";
import type { Vector2 } from "../../../tactical/src/domain/types";

// 地形版本随存档规则固定。雷达和画布均采样同一份地表，缓存不进入进度或复盘。
export interface HeightField {
  readonly sampleStep?: number;
  readonly regionName?: Caption;
  readonly terrainVersion?: TerrainVersion;
  elevation(x: number, y: number): number;
}

const size = 1000;
const step = 4;
const stride = size / step + 1;
const fields = new Map<string, HeightField>();
const clamp = (value: number) => Math.max(0, Math.min(size, value));
const smooth = (v: number) => v * v * (3 - 2 * v);

function interpolate(grid: Float32Array, width: number, x: number, y: number, soften = false) {
  const i = Math.min(Math.floor(x), width - 2);
  const j = Math.min(Math.floor(y), width - 2);
  const u = soften ? smooth(x - i) : x - i;
  const v = soften ? smooth(y - j) : y - j;
  const a = j * width + i, b = a + width;
  return (1 - v) * ((1 - u) * grid[a] + u * grid[a + 1]) + v * ((1 - u) * grid[b] + u * grid[b + 1]);
}

export function terrainFor(seed: string, model: AircraftModel = "F-117"): HeightField {
  const key = model + ":" + seed;
  const cached = fields.get(key);
  if (cached) return cached;
  const random = new SeededRandom(seed + ":CONTOURS:1");
  const values = Float32Array.from({ length: 256 * 256 }, () => random.next());
  const noise = (x: number, y: number) => interpolate(values, 256, x + 96, y + 96, true) - .5;
  const phase = random.range(0, 2 * Math.PI);
  const angle = random.range(-1.3, 1.3);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const grid = new Float32Array(stride * stride);
  for (let j = 0; j < stride; j++) {
    for (let i = 0; i < stride; i++) {
      const x = i * step - 500, y = j * step - 500;
      const u = x * cos - y * sin + 140 * noise(x / 270, y / 240);
      const v = y * cos + x * sin + 110 * noise(x / 280 + 9, y / 260);
      const ridges = Math.cos(u / 54 + phase + 1.4 * noise(u / 130, v / 210));
      const relief = 19 * noise(u / 160, v / 230) + 10 * noise(u / 78, v / 103)
        + 4 * noise(u / 36, v / 49) + 1.7 * noise(u / 17, v / 23) + .6 * noise(u / 10, v / 11);
      if (model === "F-35A") {
        // 两岸保留缓丘，谷底随种子摆动。河床仅表示低地，允许现有地面目标部署。
        const river = 110 * Math.sin(y / 130 + phase) + 34 * Math.cos(y / 55) + 23 * noise(x / 100, y / 45);
        const distance = Math.abs(x - river);
        const bank = smooth(Math.min(1, distance / 145));
        grid[j * stride + i] = 5 + Math.min(distance / 9, 1) * 4 + bank * (15 + 5 * ridges + .7 * relief);
      } else {
        grid[j * stride + i] = 26 + 9 * ridges + relief;
      }
    }
  }
  const field: HeightField = {
    elevation: (x, y) => interpolate(grid, stride, clamp(x) / step, clamp(y) / step),
  };
  if (fields.size >= 6) fields.delete(fields.keys().next().value!);
  fields.set(key, field);
  return field;
}

export type TerrainVersion = "km-1" | "km-2";
type TerrainSource = (seed: string, model?: AircraftModel, version?: TerrainVersion) => HeightField;

// 首飞时固定三代地表。新规划使用最新版，未带版本且已经推进的老任务沿用二代粗网格。
export function missionTerrain(mission: { seed: string; elapsedMs: number }, model: AircraftModel = "F-117", generate?: TerrainSource) {
  if (generate) {
    const version = "terrainVersion" in mission && mission.terrainVersion;
    if (version === "km-1" || version === "km-2") return generate(mission.seed, model, version);
    if (mission.elapsedMs === 0) return generate(mission.seed, model);
  }
  return terrainFor(mission.seed, model);
}

export function markTerrain<T extends object>(mission: T) {
  return { ...mission, terrainVersion: "km-2" as const };
}

// 游戏内相对高度。固定离地飞行，沿视线只取最强阻挡，避免多个采样点重复衰减。
export function terrainFactor(field: HeightField, site: Vector2, plane: Vector2): number {
  const dx = plane.x - site.x, dy = plane.y - site.y;
  const count = Math.ceil(Math.hypot(dx, dy) / (field.sampleStep ?? step));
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
