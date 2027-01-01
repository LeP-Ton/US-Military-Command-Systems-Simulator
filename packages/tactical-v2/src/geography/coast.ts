import { clamp, extentKm, mix, smooth } from "./terrainMath";
export { coastline } from "@usaf/sim-core";

// 用到最近海面的距离压低海岸。单独沿每一行向东拉伸，会在岬角后方产生平行条纹。
export function shapeCoast(grid: Float32Array, shore: (y: number) => number) {
  const stride = extentKm + 1;
  const edge = Float32Array.from({ length: stride }, (_, y) => shore(y));
  const width = 72;
  for (let y = 0; y < stride; y++) {
    const row = y * stride;
    grid.fill(0, row, row + Math.ceil(edge[y]));
    const top = Math.max(y - width, 0), bottom = Math.min(y + width, extentKm);
    const limit = Math.max(...edge.subarray(top, bottom + 1)) + width;
    for (let x = Math.ceil(edge[y]); x < limit; x++) {
      let d2 = width ** 2;
      for (let j = top; j <= bottom; j++) {
        const dx = Math.max(0, x - edge[j]);
        d2 = Math.min(d2, dx * dx + (j - y) ** 2);
      }
      grid[row + x] *= smooth(clamp(Math.sqrt(d2) / width));
    }
  }
}

type Shore = (y: number) => number;
const profiles = new WeakMap<Shore, ReturnType<typeof buildProfile>>();

// 仅供着色，两代共用相同的公里采样。找最近的岸段，避免按纬线拉伸浅滩。
// 同一海岸的各档图幅共享一份窄带距离场，外海不再细分。
function buildProfile(shore: Shore) {
  const radius = 96;
  const edge = Float32Array.from({ length: extentKm + 1 }, (_, y) => shore(y));
  const left = Math.floor(Math.min(...edge)) - radius;
  const stride = Math.ceil(Math.max(...edge)) + radius - left + 1;
  const grid = new Float32Array(stride * edge.length).fill(radius * radius);
  for (let y = 0; y <= extentKm; y++) {
    const row = y * stride;
    for (let j = Math.max(0, y - radius); j <= Math.min(extentKm, y + radius); j++) {
      const dy2 = (y - j) ** 2, center = edge[j] - left;
      const span = Math.sqrt(radius * radius - dy2);
      const last = Math.floor(center + span);
      for (let i = Math.ceil(center - span); i <= last; i++) {
        grid[row + i] = Math.min(grid[row + i], dy2 + (i - center) ** 2);
      }
    }
    for (let i = 0; i < stride; i++) grid[row + i] = Math.sqrt(grid[row + i]);
  }
  return (y: number) => {
    const x0 = shore(y);
    const row = Math.min(Math.floor(y), extentKm - 1);
    const v = y - row;
    // 亚公里范围用原曲线的法线修正像素覆盖率，保证海陆分界在原始岸线上。
    const normal = 1 / Math.hypot(1, (shore(y + .25) - shore(y - .25)) * 2);
    function distance(x: number) {
      const col = Math.floor(x - left);
      if (col < 0 || col >= stride - 1) return radius;
      const a = row * stride + col, b = a + stride, u = x - left - col;
      const d = mix(mix(grid[a], grid[a + 1], u), mix(grid[b], grid[b + 1], u), v);
      const local = Math.abs(x - x0) * normal;
      return mix(local, d, smooth(clamp(local)));
    }
    return { x: x0, normal, distance };
  };
}

export function coastalProfile(shore: Shore) {
  const cached = profiles.get(shore);
  if (cached) return cached;
  const profile = buildProfile(shore);
  profiles.set(shore, profile);
  return profile;
}
