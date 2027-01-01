import type { AircraftModel } from "../../../tactical/src/config/aircraftProfiles";
import { SeededRandom, type Caption } from "@usaf/sim-core";

// 地形版本随存档规则固定。雷达和画布均采样同一份地表，缓存不进入进度或复盘。
export interface HeightField {
  readonly sampleStep?: number;
  readonly coast?: import("@usaf/sim-core").CoastMap;
  readonly shore?: (y: number) => number;
  readonly regionName?: Caption;
  readonly terrainVersion?: TerrainVersion;
  elevation(x: number, y: number): number;
}

const size = 1000;
export const legacyStep = 4;
const stride = size / legacyStep + 1;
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
      const x = i * legacyStep - 500, y = j * legacyStep - 500;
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
    elevation: (x, y) => interpolate(grid, stride, clamp(x) / legacyStep, clamp(y) / legacyStep),
  };
  if (fields.size >= 6) fields.delete(fields.keys().next().value!);
  fields.set(key, field);
  return field;
}

export type TerrainVersion = "km-1" | "km-2";
