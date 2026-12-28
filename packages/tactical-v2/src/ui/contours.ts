import { estimateShadow, type Site } from "../domain/shadow";
import type { HeightField } from "../domain/terrain";
import type { RouteState } from "../../../tactical/src/domain/types";

const maps = new WeakMap<HeightField, HTMLCanvasElement>();
const shadows = new WeakMap<HeightField, { key: string; canvas: HTMLCanvasElement; grid: Uint8Array }>();

// 沿用门户的高程分带、坡度补偿和明暗层次。在离屏画布生成，静态图不随模拟帧刷新。
export function contourMap(field: HeightField) {
  const cached = maps.get(field);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  const size = 1400;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const raster = ctx.createImageData(size, size);
  const prev = new Float32Array(size);
  const interval = 1.32;
  for (let y = 0; y < size; y++) {
    let left = field.elevation(0, y * 1000 / size);
    for (let x = 0; x < size; x++) {
      const h = field.elevation(x * 1000 / size, y * 1000 / size);
      const dx = h - left, dy = y ? h - prev[x] : 0;
      const slope = Math.abs(dx) + Math.abs(dy);
      const band = Math.round(h / interval);
      const ink = Math.max(0, 1 - Math.abs(h - interval * band) / (.001 + slope * 1.1)) * (band % 4 === 0 ? 1 : .54);
      const shade = Math.min(7, Math.max(-7, (dx + dy) * 32));
      const i = 4 * (y * size + x);
      raster.data[i] = 5 + h * .23 + ink * 25 + shade * .5;
      raster.data[i + 1] = 17 + h * .66 + ink * 48 + shade;
      raster.data[i + 2] = 16 + h * .53 + ink * 35 + shade * .86;
      // 低处转为冷青色，明暗与等高线仍由同一份高程驱动。
      const lowland = Math.max(0, Math.min(1, (12 - h) / 5));
      raster.data[i + 1] += lowland * 28;
      raster.data[i + 2] += lowland * 39;
      raster.data[i + 3] = 255;
      prev[x] = left = h;
    }
  }
  ctx.putImageData(raster, 0, 0);
  maps.set(field, canvas);
  return canvas;
}

// 缓存只按可见报告取值。全景和普通视图相互切换时，不沿用不同坐标或误差的阴影。
export function shadowMap(field: HeightField, site: Site, modern = false) {
  const key = (modern ? "v3" : "v2") + JSON.stringify(site);
  const cached = shadows.get(field);
  if (cached?.key === key) return cached.canvas;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 500;
  const ctx = canvas.getContext("2d")!;
  const classify = estimateShadow(field, site);
  const { position, range = 0 } = site;
  const grid = new Uint8Array(250 * 250);
  const lower = (value: number) => Math.max(0, Math.floor((value - range) / 4));
  const upper = (value: number) => Math.min(250, Math.ceil((value + range) / 4));
  for (let y = lower(position.y); y < upper(position.y); y++) {
    for (let x = lower(position.x); x < upper(position.x); x++) {
      const kind = classify({ x: x * 4 + 2, y: y * 4 + 2 });
      if (kind === "masked") ctx.fillStyle = "rgba(72,219,255,.25)";
      else if (kind === "uncertain") {
        const stripe = (x + y) % (modern ? 8 : 5) < 2;
        ctx.fillStyle = modern ? (stripe ? "#b5d4eb47" : "#809baf0c")
          : (stripe ? "rgba(250,209,115,.27)" : "rgba(250,209,115,.035)");
      }
      else continue;
      grid[y * 250 + x] = kind === "masked" ? 1 : 2;
      ctx.fillRect(x * 2, y * 2, 2, 2);
    }
  }
  shadows.set(field, { key, canvas, grid });
  return canvas;
}

// 加宽航段底色，保留上层航线的方向箭头、状态和航点。
export function markRoute(ctx: CanvasRenderingContext2D, field: HeightField, site: Site, route: RouteState, scale: number, modern = false) {
  // 直接复用同一张阴影网格，避免航线动画每帧重新计算各站点的视线。
  shadowMap(field, site, modern);
  const { grid } = shadows.get(field)!;
  ctx.save();
  ctx.lineWidth = (modern ? 7 : 8) / scale;
  for (let i = 1; i < route.waypoints.length; i++) {
    const from = route.waypoints[i - 1].position, to = route.waypoints[i].position;
    const dx = to.x - from.x, dy = to.y - from.y;
    const steps = Math.ceil(Math.hypot(dx, dy) / 6);
    for (let j = 0; j < steps; j++) {
      const t = (j + .5) / steps;
      const x = Math.min(249, Math.floor((from.x + dx * t) / 4));
      const y = Math.min(249, Math.floor((from.y + dy * t) / 4));
      const kind = grid[y * 250 + x];
      if (kind === 1) ctx.strokeStyle = modern ? "#52e7ff85" : "rgba(72,219,255,.74)";
      else if (kind === 2 && j % 2 === 0) ctx.strokeStyle = modern ? "#afcde2a6" : "rgba(255,199,89,.9)";
      else continue;
      ctx.beginPath();
      ctx.moveTo(from.x + dx * j / steps, from.y + dy * j / steps);
      ctx.lineTo(from.x + dx * (j + 1) / steps, from.y + dy * (j + 1) / steps);
      ctx.stroke();
    }
  }
  ctx.restore();
}
