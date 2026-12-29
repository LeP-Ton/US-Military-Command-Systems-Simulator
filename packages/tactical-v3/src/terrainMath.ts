import { SeededRandom } from "@usaf/sim-core";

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
