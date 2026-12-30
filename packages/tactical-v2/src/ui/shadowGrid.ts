import { estimateShadow, type Site } from "../domain/shadow";
import type { HeightField } from "../domain/terrain";
import { extentKm } from "../geography/terrainMath";
import type { Vector2 } from "../edition";
import { contourDetail } from "./contourRaster";
import type { Camera } from "./mapCamera";

export const masked = 1, uncertain = 2;
const clear = 3; // 0 留给未采样的格子。
type Classify = ReturnType<typeof estimateShadow>;

// 固定全图格网原点，避免拖动时同一处地形的分类跳变。四周多取一格供边缘插值。
export function shadowWindow(view: Camera, site: Site) {
  if (!site.range) return;
  const step = [4, 2, 1][contourDetail(view.zoom)];
  const limit = extentKm / step;
  const radius = site.range / step;
  function bounds(axis: keyof Vector2) {
    const start = view[axis] * limit;
    const center = site.position[axis] / step;
    return [
      Math.max(0, Math.floor(start) - 1, Math.floor(center - radius)),
      Math.min(limit, Math.ceil(start + limit / view.zoom) + 1, Math.ceil(center + radius)),
    ];
  }
  const [x, right] = bounds("x"), [y, bottom] = bounds("y");
  if (x < right && y < bottom) return { x, y, width: right - x, height: bottom - y, step };
}

type Window = NonNullable<ReturnType<typeof shadowWindow>>;
export type ShadowGrid = Window & { cells: Uint8Array };

// 一次只保留当前地表、当前报告的三档采样。拖动后只需补算新露出的区域。
export function shadowSamples(field: HeightField, site: Site) {
  const classify = estimateShadow(field, site);
  const levels = new Map<number, Uint8Array>();
  function* sample(area: Window): Generator<void, ShadowGrid> {
    const { x, y, width, height, step } = area;
    const stride = extentKm / step;
    const cache = levels.get(step) ?? new Uint8Array(stride * stride);
    levels.set(step, cache);
    const cells = new Uint8Array(width * height);
    for (let j = 0; j < height; j++) {
      const offset = (y + j) * stride + x;
      for (let i = 0; i < width; i++) {
        if (cache[offset + i]) continue;
        const kind = classify({ x: (x + i + .5) * step, y: (y + j + .5) * step });
        cache[offset + i] = kind === "masked" ? masked : kind === "uncertain" ? uncertain : clear;
      }
      cells.set(cache.subarray(offset, offset + width), j * width);
      yield;
    }
    return { ...area, cells };
  }
  return { site, sample, classify };
}

// 航线使用自身的中点取样，放大前后不因底图分辨率变化而改变研判。合并连续同类航段。
export function shadowLine(classify: Classify, from: Vector2, to: Vector2) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const count = Math.ceil(Math.hypot(dx, dy));
  const point = (i: number) => ({ x: from.x + dx * i / count, y: from.y + dy * i / count });
  const spans: { kind: "masked" | "uncertain"; from: Vector2; to: Vector2 }[] = [];
  let start = 0;
  let previous: ReturnType<Classify> = "outside";
  for (let i = 0; i <= count; i++) {
    const kind = i < count ? classify(point(i + .5)) : "outside";
    if (kind === previous) continue;
    if (previous === "masked" || previous === "uncertain") {
      spans.push({ kind: previous, from: point(start), to: point(i) });
    }
    start = i;
    previous = kind;
  }
  return spans;
}
