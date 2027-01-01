import { SeededRandom } from "./SeededRandom";

export const extentKm = 1000;
export const clamp = (v: number) => Math.min(1, Math.max(0, v));
export const mix = (a: number, b: number, t: number) => a + t * (b - a);
export const smooth = (v: number) => v * v * (3 - 2 * v);

export function texture(seed: string) {
  const random = new SeededRandom(seed);
  const tile = Float32Array.from({ length: 256 * 256 }, () => random.next() * 2 - 1);
  const sample = (i: number, j: number) => tile[(i & 255) + ((j & 255) << 8)];
  function noise(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y);
    const u = smooth(x - i), v = smooth(y - j);
    return mix(mix(sample(i, j), sample(i + 1, j), u),
      mix(sample(i, j + 1), sample(i + 1, j + 1), u), v);
  }
  return { sample, noise };
}

// 按纬度生成西岸边界，外海最窄处仍为舰艇留出巡航带。多个尺度分别形成海湾、岬角与潮滩。
export function coastline(seed: string) {
  const { noise } = texture(seed + ":SHORE");
  return (y: number) => 356 + 94 * noise(y / 146, 3) + 41 * noise(y / 51, 7)
    + 16 * noise(y / 19, 21) + 6 * noise(y / 6, 43) + 2 * noise(y / 2, 71);
}
