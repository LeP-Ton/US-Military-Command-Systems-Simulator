import { coastMap, coastNames, type CoastVersion, type CoastLayout } from "@usaf/sim-core";
import { regionFor, type Region } from "./region";
import { terrainFor, type HeightField, type TerrainVersion } from "./classic";
import { clamp, extentKm, mix, smooth, texture } from "./terrainMath";
import { coastline, shapeCoast } from "./coast";
import { regionalGrid } from "./landforms";

export { clamp, extentKm, mix, texture } from "./terrainMath";

// 横向单位为公里。河道用连续中心线和局部法线宽度表示，避免斜向河段变窄。
export function valleyRiver(base: HeightField, seed: string) {
  const { noise } = texture(seed + ":CHANNELS");
  const floor = new Float32Array(251);
  for (let row = 0; row <= 250; row++) {
    let min = Infinity;
    for (let x = 0; x <= extentKm; x += 4) {
      const h = base.elevation(x, row * 4);
      if (h < min) { min = h; floor[row] = x; }
    }
  }
  const axis = (i: number) => floor[Math.max(0, Math.min(250, i))];
  const center = (y: number) => {
    const j = Math.floor(y / 4), t = y / 4 - j;
    // 平滑旧地表的谷底折线，再叠加不同长度的河曲。
    let a = 0, b = 0;
    for (let k = -3; k <= 3; k++) {
      a += (4 - Math.abs(k)) * axis(j + k);
      b += (4 - Math.abs(k)) * axis(j + 1 + k);
    }
    return mix(a, b, t) / 16 + 5.2 * noise(y / 14, 17) + 1.9 * noise(y / 5.5, 24)
      + .55 * noise(y / 1.7, 36) + .14 * noise(y / .6, 58);
  };
  function channel(y: number) {
    const x = center(y);
    const slope = (center(y + .22) - center(y - .22)) / .44;
    const width = .93 + .32 * noise(y / 48, 42) + .17 * noise(y / 6, 43) + .08 * noise(y / 1.2, 45);
    return { x, normal: 1 / Math.hypot(1, slope), width };
  }
  return { channel };
}

export interface Landscape extends HeightField {
  readonly region?: Region;
  water?: ReturnType<typeof valleyRiver>;
}

const stride = extentKm + 1;
const cache = new Map<string, Landscape>();
type Model = Parameters<typeof terrainFor>[1];

// 首版公里网格仅服务已保存的任务。沿用原噪声键、河岸形状和浮点取整。
function previousGrid(seed: string, model: Model) {
  const key = model + ":" + seed;
  const base = terrainFor(seed, model);
  const water = model === "F-35A" ? valleyRiver(base, seed) : undefined;
  const { noise } = texture(key + ":RELIEF");
  const grid = new Float32Array(stride * stride);
  for (let y = 0; y <= extentKm; y++) {
    const river = water?.channel(y);
    for (let x = 0; x <= extentKm; x++) {
      const a = noise(x / 41, y / 36);
      const b = noise(y / 19, x / 22);
      const u = .8 * x + .6 * y + a * 11 + b * 3.5;
      const v = .8 * y - .6 * x + 12 * noise(x / 32, y / 52);
      const h = base.elevation(x + 6 * a + 2 * b, y + 5 * b);
      // 保留山系的走向，用扭曲的山脊和沟壑打破周期性平行纹。
      const spine = Math.abs(noise(u / 17, v / 29) + .42 * noise(v / 11, u / 8)
        + .19 * noise(u / 3.2, v / 5.3) + .08 * noise(v / 2.3, u / 1.6));
      const height = h + (.37 - spine) * (1.2 + 4 * clamp((h - 13) / 18)) + .55 * b;
      if (!river) {
        grid[y * stride + x] = height;
        continue;
      }
      const d = Math.abs(x - river.x);
      const floodplain = 7.6 + .9 * a + .22 * b + .04 * d - 2.8 * Math.exp(-d * d / 3);
      grid[y * stride + x] = mix(floodplain, height, smooth(clamp((d - 3) / 22)));
    }
  }
  return { grid, water };
}

// 一公里高程网格同时提供给卫星、等高线、雾和逐站遮蔽。亚公里材质不参与判定。
export function landscape(seed: string, model: Model = "F-117", version: TerrainVersion = "km-2", layout?: CoastLayout, coastVersion: CoastVersion = 1): Landscape {
  const key = version + ":" + model + ":" + coastVersion + ":" + (layout ?? "") + ":" + seed;
  const found = cache.get(key);
  if (found) return found;
  const region = regionFor(seed, version);
  const { grid, water } = version === "km-1"
    ? previousGrid(seed, model)
    : regionalGrid(seed, region, model === "F-35A");
  const coast = model === "F-35B" && layout ? coastMap(seed, layout, coastVersion) : undefined;
  const shore = model === "F-35B" && !coast ? coastline(seed) : undefined;
  if (coast) {
    for (let y = 0; y <= extentKm; y++) for (let x = 0; x <= extentKm; x++) {
      grid[y * stride + x] *= smooth(clamp(coast.distance(x, y) / 72));
    }
  }
  if (shore) shapeCoast(grid, shore);
  const result: Landscape = {
    coast, shore,
    region, water, sampleStep: 1, terrainVersion: version,
    regionName: coast ? coastNames[coast.layout] : shore ? ["滨海", "Littoral"] : version === "km-2" ? region.name : undefined,
    elevation(x, y) {
      x = Math.max(0, Math.min(extentKm, x));
      y = Math.max(0, Math.min(extentKm, y));
      const i = Math.min(extentKm - 1, Math.floor(x)), j = Math.min(extentKm - 1, Math.floor(y));
      const a = j * stride + i, b = a + stride;
      return mix(mix(grid[a], grid[a + 1], x - i), mix(grid[b], grid[b + 1], x - i), y - j);
    },
  };
  if (cache.size >= 3) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}
