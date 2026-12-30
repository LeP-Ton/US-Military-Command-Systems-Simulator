import type { Landscape } from "../geography/landscape";
import { clamp, extentKm, mix } from "../geography/terrainMath";

export const stride = extentKm + 1;

// 只平滑绘图用的副本。两次滑动平均得到对称三角核，边缘沿用最近的高程。
function* smoothHeights(grid: Float32Array, radius: number) {
  const line = new Float32Array(stride);
  for (const jump of [1, stride]) {
    for (let row = 0; row < stride; row++) {
      const start = jump === 1 ? row * stride : row;
      for (let i = 0; i < stride; i++) line[i] = grid[start + i * jump];
      let sum = line[0] * radius;
      for (let i = 0; i <= radius; i++) sum += line[i];
      for (let i = 0; i < stride; i++) {
        grid[start + i * jump] = sum / (2 * radius + 1);
        sum += line[Math.min(extentKm, i + radius + 1)] - line[Math.max(0, i - radius)];
      }
      if (row % 128 === 127) yield;
    }
  }
}

// 画布向下为南。西北光落在向东、向南升高的坡面，平地的亮度修正为零。
function light(grid: Float32Array, west: number, east: number, north: number, south: number, gain: number) {
  const dx = (grid[east] - grid[west]) * gain;
  const dy = (grid[south] - grid[north]) * gain;
  return (.8 * dx + .6 * dy + .5) / Math.sqrt(1 + dx * dx + dy * dy) - .5;
}

// 在原始公里格网上合成山系和局部坡面的晕渲，避免为 3840 像素图幅另建全尺寸高程缓存。
export function* contourRelief(field: Landscape, radius: number) {
  const heights = new Float32Array(stride * stride);
  for (let y = 0; y < stride; y++) {
    for (let x = 0; x < stride; x++) heights[y * stride + x] = field.elevation(x, y);
    if (y % 64 === 63) yield;
  }
  yield* smoothHeights(heights, radius);
  yield* smoothHeights(heights, radius);
  const broad = heights.slice();
  yield* smoothHeights(broad, 6);
  const shade = new Float32Array(heights.length);
  for (let y = 0; y < stride; y++) {
    const north = y === 0 ? 0 : stride, south = y === extentKm ? 0 : stride;
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const west = x === 0 ? i : i - 1, east = x === extentKm ? i : i + 1;
      const mountain = light(broad, west, east, i - north, i + south, 1.45);
      const local = light(heights, west, east, i - north, i + south, .68);
      const value = 15 * mountain + 12 * local;
      shade[i] = value < 0 ? value * .72 : value * 1.15;
    }
    if (y % 64 === 63) yield;
  }
  return { heights, shade };
}

// 用三次 B 样条连接公里格点，避免放大后在格点处形成尖角。方形图幅的两轴共用插值权重。
export function heightRows(grid: Float32Array, size: number) {
  const step = extentKm / size;
  const weights = Array.from({ length: size }, (_, i) => {
    const x = (i + .5) * step, k = Math.floor(x), t = x - k, u = 1 - t;
    return {
      left: Math.max(k - 1, 0), k, right: Math.min(k + 2, extentKm),
      a: u ** 3 / 6, b: (4 - 6 * t * t + 3 * t ** 3) / 6,
      c: (4 - 6 * u * u + 3 * u ** 3) / 6, d: t ** 3 / 6,
    };
  });
  const profile = new Float32Array(stride);
  // 求坡度及曲率只需要相邻三行，每读一行就复用最早的缓冲区。
  const rows = Array.from({ length: 3 }, () => new Float32Array(size));
  return (j: number) => {
    const v = weights[j];
    const a = v.left * stride, b = v.k * stride, c = b + stride, d = v.right * stride;
    for (let i = 0; i < stride; i++) {
      profile[i] = v.a * grid[a + i] + v.b * grid[b + i] + v.c * grid[c + i] + v.d * grid[d + i];
    }
    const row = rows[j % 3];
    for (let i = 0; i < size; i++) {
      const u = weights[i];
      row[i] = u.a * profile[u.left] + u.b * profile[u.k] + u.c * profile[u.k + 1] + u.d * profile[u.right];
    }
    return row;
  };
}

// 统一的相对高度色带。低地偏冷，向高处逐渐提亮并降低饱和度，蓝色留给水系。
const stops = [
  [4, 4, 19, 23], [8, 5, 24, 29], [10.56, 6, 30, 31], [15.84, 8, 37, 33],
  [21.12, 12, 45, 36], [26.4, 18, 50, 39], [31.68, 27, 57, 45],
  [36.96, 39, 65, 52], [42.24, 51, 73, 60], [52.8, 70, 90, 77],
];

// 在色带之间连续过渡，缩放和切换地域不改变同一高度的底色。
export function heightPalette() {
  const colors = Array.from({ length: 1 + Math.ceil(stops[stops.length - 1][0] * 32) }, (_, i) => {
    const h = i / 32;
    let k = 1;
    while (k < stops.length - 1 && h > stops[k][0]) k++;
    const a = stops[k - 1], b = stops[k];
    const t = clamp((h - a[0]) / (b[0] - a[0]));
    return { r: mix(a[1], b[1], t), g: mix(a[2], b[2], t), b: mix(a[3], b[3], t) };
  });
  return (h: number) => colors[Math.max(0, Math.min(colors.length - 1, Math.round(h * 32)))];
}

export function lineInk(height: number, gradient: number, interval: number, curvature: number) {
  if (gradient < .00001) return 0;
  // 折叠到最近主线和中间线之间。距离以基本等高距计，0 是主线，2 是中间线，1 是细线。
  const level = height / interval;
  const distance = Math.abs(level - 4 * Math.round(level / 4));
  const pitch = interval / gradient;
  let ink = 1 - distance * pitch / 1.38;
  if (pitch > 2) ink = Math.max(ink, .57 * clamp((pitch - 2) / 2) * (1 - (2 - distance) * pitch / 1.12));
  if (pitch > 5) ink = Math.max(ink, .40 * clamp((pitch - 5) / 4) * (1 - Math.abs(distance - 1) * pitch));
  if (pitch > 15) {
    const half = Math.abs(Math.abs(distance - 1) - .5);
    ink = Math.max(ink, .27 * clamp((pitch - 15) / 10) * (1 - half * pitch / .94));
  }
  // 局部峰谷附近，用坡度与二阶差分估算小圈半径，淡去只有一两个像素的碎点。
  return Math.max(0, ink) * clamp((2 * gradient / (curvature + .00001) - 1) / 2);
}
