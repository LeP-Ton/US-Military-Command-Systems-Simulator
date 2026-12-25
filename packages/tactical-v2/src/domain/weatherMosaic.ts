import type { Vector2, WeatherCell, WeatherKind } from "../../../tactical/src/domain/types";
import type { HeightField } from "./terrain";
import { mix, weatherDensity } from "./weatherDensity";
import { weatherPhase } from "./weatherPhase";

export const weatherLevels = 12;

interface Mosaic {
  columns: number;
  rows: number;
  levels: Uint8Array;
}

type Pattern = {
  sample: ReturnType<typeof weatherDensity>;
  slices: Map<number, Float32Array>;
};

const patterns = new WeakMap<Vector2, Partial<Record<WeatherKind, Pattern>>>();
const frames = new WeakMap<WeatherCell, { terrain: HeightField; elapsedMs: number; grid: Mosaic }>();

// 每秒采两次连续密度场，按任务绝对时间插值。仅保留相邻切片，回看、跳时和读档可直接重算。
function densityPair(cell: WeatherCell, kind: WeatherKind, columns: number, rows: number, tick: number) {
  let cached = patterns.get(cell.origin);
  if (!cached) {
    cached = {};
    patterns.set(cell.origin, cached);
  }
  const { sample, slices } = cached[kind] ??= { sample: weatherDensity(cell, kind), slices: new Map() };
  function slice(index: number): Float32Array {
    const previous = slices.get(index);
    if (previous) return previous;
    const values = new Float32Array(columns * rows);
    for (let i = 0; i < values.length; i++) {
      const u = 2 * (i % columns + .5) / columns - 1;
      const v = 2 * (Math.floor(i / columns) + .5) / rows - 1;
      values[i] = sample(u, v, index / 2);
    }
    for (const key of slices.keys()) if (key !== tick && key !== tick + 1) slices.delete(key);
    slices.set(index, values);
    return values;
  }
  return { start: slice(tick), end: slice(tick + 1) };
}

export function weatherMosaic(cell: WeatherCell, terrain: HeightField, elapsedMs: number): Mosaic {
  const existing = frames.get(cell);
  if (existing?.terrain === terrain && existing.elapsedMs === elapsedMs) return existing.grid;
  const columns = Math.max(1, Math.round(cell.baseSize.width / 7));
  const rows = Math.max(1, Math.round(cell.baseSize.height / 7));
  const { from, to, blend } = weatherPhase(cell, elapsedMs);
  const tick = Math.floor(elapsedMs / 500);
  const fraction = elapsedMs / 500 - tick;
  const source = densityPair(cell, from, columns, rows, tick);
  const target = from === to ? undefined : densityPair(cell, to, columns, rows, tick);
  const fogWeight = from === "FOG" ? 1 - blend : to === "FOG" ? blend : 0;
  const levels = new Uint8Array(columns * rows);
  const heights = fogWeight ? new Float32Array(levels.length) : undefined;
  let mean = 0;
  if (heights) {
    for (let i = 0; i < heights.length; i++) {
      heights[i] = terrain.elevation(
        cell.x + (i % columns + .5) * cell.width / columns,
        cell.y + (Math.floor(i / columns) + .5) * cell.height / rows,
      );
      mean += heights[i];
    }
    mean /= heights.length;
  }
  // 先融合连续密度，再统一决定色阶与覆盖。换型时每格只画一次，不叠加两份天气效果。
  for (let i = 0; i < levels.length; i++) {
    let density = mix(source.start[i], source.end[i], fraction);
    if (target) density = mix(density, mix(target.start[i], target.end[i], fraction), blend);
    if (heights) density += fogWeight * .44 * Math.tanh((mean - heights[i]) / 5);
    levels[i] = Math.min(weatherLevels, Math.max(0, Math.ceil(density * weatherLevels)));
  }
  const grid = { columns, rows, levels };
  frames.set(cell, { elapsedMs, terrain, grid });
  return grid;
}

export function inWeather(position: Vector2, cell: WeatherCell, terrain: HeightField, elapsedMs: number): boolean {
  const u = (position.x - cell.x) / cell.width;
  const v = (position.y - cell.y) / cell.height;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
  const { columns, rows, levels } = weatherMosaic(cell, terrain, elapsedMs);
  return levels[Math.floor(v * rows) * columns + Math.floor(u * columns)] > 0;
}

export function mosaicSpeedFactor(position: Vector2, cells: WeatherCell[], terrain: HeightField, elapsedMs: number) {
  return cells.reduce((factor, cell) => inWeather(position, cell, terrain, elapsedMs)
    ? Math.min(factor, weatherPhase(cell, elapsedMs).speed) : factor, 1);
}
