import { drawPicture } from "./picture";
import { SeededRandom } from "@usaf/sim-core";
import type { HeightField } from "@usaf/tactical-v2/terrain";

// 同一任务的视图和复盘共用底图，地形缓存淘汰后画布也可回收。
const maps = new WeakMap<HeightField, { seed: string; valley: boolean; tactical: boolean; canvas: HTMLCanvasElement }>();
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + t * (b - a);
const smooth = (v: number) => v * v * (3 - 2 * v);

// 只以任务种子派生地表纹理，不读取目标、真实雷达或战役随机流。
function texture(seed: string) {
  const random = new SeededRandom(seed + ":SATELLITE:1");
  const tile = Float32Array.from({ length: 512 * 512 }, () => random.next() * 2 - 1);
  function sample(i: number, j: number) {
    return tile[(i & 511) + ((j & 511) << 9)];
  }
  function noise(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y);
    const u = smooth(x - i), v = smooth(y - j);
    return mix(mix(sample(i, j), sample(i + 1, j), u),
      mix(sample(i, j + 1), sample(i + 1, j + 1), u), v);
  }
  return { sample, noise };
}

// 谷地的田块按地段改变宽度和方向。耕地、林缘和积雪均为视觉材质。
function farmland(x: number, y: number, sample: (x: number, y: number) => number) {
  const u = x * .92 + y * .39, v = y * .92 - x * .39;
  const a = Math.floor(u / 72), b = Math.floor(v / 86);
  const angle = sample(a, b);
  const s = (u + v * angle * .6) / (11 + angle * 5);
  const t = (v - u * angle * .6) / (19 - angle * 6);
  const i = Math.floor(s), j = Math.floor(t);
  const edge = Math.min((s - i) * 11, (t - j) * 19);
  const tone = sample(i + 54, j + 23);
  return edge < .65 ? (angle > .12 ? 1.2 : -.85) : tone;
}

export function renderSatellite(field: HeightField, seed: string, valley: boolean, size: number, pixels: Uint8ClampedArray) {
  const { sample, noise } = texture(seed + (valley ? ":VALLEY" : ":RIDGES"));
  const step = 1000 / size;
  const heights = new Float32Array(size * size);
  const relief = new Float32Array(size * size);
  const cover = new Float32Array(size * size);
  // 纹理微地貌仅用于光照，主脊、山谷和水系始终取自模拟地表。
  for (let j = 0; j < size; j++) {
    const y = j * step;
    for (let i = 0; i < size; i++) {
      const x = i * step, k = j * size + i;
      const h = heights[k] = field.elevation(x, y);
      const broad = noise(x / 53, y / 53);
      const p = noise(x / 12 + 71, y / 12);
      const q = noise(y / 5, x / 5);
      const grain = sample(i, j);
      const u = x + broad * 16 + q * 1.7, v = y + 7 * p + grain * .45;
      const coarse = noise((u + v) / 34, (v - u) / 21);
      const fine = noise(u / 8 + q, v / 10);
      const rock = Math.abs(coarse + .36 * fine + .17 * noise(u / 3, v / 3) + .054 * grain);
      const foothills = clamp((h - 11) / 13);
      relief[k] = h - (rock - .4) * (1.35 * foothills + .12) + .06 * q + .045 * grain;
      cover[k] = broad + .55 * p + .35 * q + .19 * grain;
    }
  }

  // 从西北方向扫描地平线，背光坡面保留蓝灰漫反射。
  const horizon = new Float32Array(size);
  for (let j = 0; j < size; j++) {
    const y = j * step;
    for (let i = size - 1; i >= 0; i--) {
      const x = i * step, k = j * size + i;
      const h = heights[k], z = relief[k], veg = cover[k];
      const dx = (relief[i === size - 1 ? k : k + 1] - relief[i ? k - 1 : k]) / (2 * step);
      const dy = (relief[j === size - 1 ? k : k + size] - relief[j ? k - size : k]) / (2 * step);
      const shade = i ? horizon[i - 1] - step * .27 : z;
      horizon[i] = Math.max(shade, z);
      const light = clamp((.52 + dx * 1.32 + dy * 1.78) / Math.sqrt(1 + 6 * (dx * dx + dy * dy)));
      const sun = light * (1 - .8 * clamp((shade - z) * 2));
      const grain = sample(j + 34, i);
      const stone = clamp((h + veg * 5 - (valley ? 25 : 28)) / 5 + .48 * (h - z));
      const snow = valley ? 0 : clamp((h - 36 + veg * 2 - (dx + dy) * 2 + (h - z) * 2) / 2);
      const meadow = clamp((veg + .03) * 2.4 + (20 - h) / 13);
      const pasture = clamp((valley ? 20 : 16) - h + veg * 3);
      const canopy = 1 + .23 * grain + .16 * veg;
      let r = (43 + meadow * 52) * canopy, g = (67 + meadow * 36) * canopy, b = (48 + meadow * 12) * canopy;
      if (pasture > 0) {
        const plot = farmland(x, y, sample);
        const crop = clamp(.44 + plot * .52);
        const amount = pasture * clamp(.68 + veg * 1.75);
        r = mix(r, 51 + crop * 119, amount);
        g = mix(g, 71 + crop * 75, amount);
        b = mix(b, 42 + crop * 44, amount);
      }
      const mineral = 117 + 18 * veg + 11 * grain;
      r = mix(mix(r, mineral + 6, stone), 171, snow);
      g = mix(mix(g, mineral, stone), 179, snow);
      b = mix(mix(b, mineral - 10, stone), 186, snow);
      r *= .32 + sun * 1.08;
      g *= .40 + sun * .97;
      b *= .54 + sun * .79;
      if (valley && h < 9.5) {
        // 水面宽度随河床和岸线变化，中心保持连通，浅滩只出现在两侧。
        const bank = h + .76 * noise(x / 14, y / 22) + .28 * noise(x / 4, y / 5) + .1 * grain;
        const depth = clamp((8.55 - bank) / 1.55);
        const shore = clamp((9.5 - h) * 2) * clamp((9.02 - bank) * 2);
        r = mix(r, 138 - 118 * depth + 5 * veg, shore);
        g = mix(g, 146 - 66 * depth + 14 * veg, shore);
        b = mix(b, 111 - 23 * depth + 12 * veg, shore);
      }
      pixels[4 * k] = 4 + r * .84;
      pixels[4 * k + 1] = 10 + g * .87;
      pixels[4 * k + 2] = 14 + b * .92;
      pixels[4 * k + 3] = 255;
    }
  }
}

function cachedMap(field: HeightField, seed: string, valley: boolean, tactical: boolean) {
  const cached = maps.get(field);
  if (cached?.seed === seed && cached.valley === valley && cached.tactical === tactical) return cached.canvas;
  const canvas = document.createElement("canvas");
  const size = 1280;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const raster = ctx.createImageData(size, size);
  renderSatellite(field, seed, valley, size, raster.data);
  ctx.putImageData(raster, 0, 0);
  // 战术视图对原图叠加冷色暗层，减少雪峰与农田对标记的干扰，只处理一次。
  if (tactical) {
    rememberLight(canvas, raster.data);
    ctx.fillStyle = "rgba(3, 18, 22, .27)";
    ctx.fillRect(0, 0, size, size);
  }
  maps.set(field, { seed, valley, tactical, canvas });
  return canvas;
}

export function satelliteMap(field: HeightField, seed: string, valley: boolean) {
  return cachedMap(field, seed, valley, false);
}

export const satelliteLayer = {
  map: (field: HeightField, seed: string, valley: boolean) => cachedMap(field, seed, valley, true),
  draw: drawPicture,
  lightAt,
};

// 每张影像仅在生成时采样一次粗略亮度，标签移动时不用从画布回读像素。
const brightness = new WeakMap<HTMLCanvasElement, Uint8Array>();
const cells = 64;

function rememberLight(map: HTMLCanvasElement, data: Uint8ClampedArray) {
  const grid = new Uint8Array(cells * cells);
  const step = map.width / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      let sum = 0, samples = 0;
      for (let dy = 2; dy < step; dy += 5) for (let dx = 2; dx < step; dx += 5) {
        const i = 4 * ((y * step + dy) * map.width + x * step + dx);
        samples++;
        sum += (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
      }
      grid[y * cells + x] = sum / samples;
    }
  }
  brightness.set(map, grid);
}

function lightAt(map: HTMLCanvasElement, x: number, y: number) {
  const index = (v: number) => Math.min(cells - 1, Math.floor(clamp(v) * cells));
  return (brightness.get(map)?.[index(y) * cells + index(x)] ?? 0) > 66;
}
