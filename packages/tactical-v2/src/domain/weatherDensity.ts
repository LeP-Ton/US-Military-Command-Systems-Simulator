import { SeededRandom } from "@usaf/sim-core";
import type { WeatherCell, WeatherKind } from "../../../tactical/src/domain/types";

export const smooth = (t: number) => t * t * (3 - 2 * t);
export const mix = (a: number, b: number, t: number) => a + t * (b - a);
const bell = (x: number) => Math.exp(-x * x);

// 三维格点的八个角共享相同随机场，沿空间与任务时间平滑插值。
function valueNoise(random: SeededRandom) {
  const lattice = Float32Array.from({ length: 16 ** 3 }, () => random.range(-1, 1));
  const at = (x: number, y: number, z: number) => lattice[(z & 15) * 256 + (y & 15) * 16 + (x & 15)];
  return (x: number, y: number, z: number) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    const u = smooth(x - i), v = smooth(y - j);
    const plane = (s: number) => mix(
      mix(at(i, j, s), at(i + 1, j, s), u),
      mix(at(i, j + 1, s), at(i + 1, j + 1, s), u), v,
    );
    return mix(plane(k), plane(k + 1), smooth(z - k));
  };
}

// 仅在创建局部天气场时抽样随机数。任意时刻可独立重建，不依赖播放顺序。
export function weatherDensity(cell: WeatherCell, kind: WeatherKind = cell.kind) {
  const random = new SeededRandom(`WX:${cell.id}:${cell.origin.x}:${cell.origin.y}:${kind}`);
  const noise = valueNoise(random);
  const angle = random.range(0, Math.PI * 2);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const phase = random.range(0, Math.PI * 2);
  const drift = random.range(.012, .032);
  const stretch = random.range(.78, 1.25);
  const count = kind === "CLOUD" ? random.integer(4, 9) : kind === "STORM" ? random.integer(2, 5) : 0;
  const peaks = Array.from({ length: count }, () => {
    const bearing = random.range(0, 2 * Math.PI);
    const r = random.range(.16, kind === "STORM" ? .59 : .77);
    return {
      x: r * Math.cos(bearing), y: r * Math.sin(bearing),
      radius: random.range(.19, .41), phase: random.range(0, 2 * Math.PI),
      rate: random.range(.11, .26),
    };
  });

  return (u: number, v: number, seconds: number) => {
    const a = u * cos + v * sin, b = v * cos - u * sin;
    const flow = a - seconds * drift;
    const x = a + .15 * noise(flow * 1.7, 1.7 * b, seconds / 18);
    const y = b + .15 * noise(flow * 1.7 + 7, 1.7 * b, seconds / 21);
    const r2 = x * x + y * y;
    const broad = noise(flow * 2.2, b * 2.2 + 5, seconds / 11);
    const detail = .19 * noise(flow * 4.2, b * 4.2, seconds / 7)
      + .075 * noise(flow * 8, b * 8, seconds / 4);
    const edge = .86 * Math.max(Math.abs(u), Math.abs(v)) ** 12;
    if (kind === "FOG") {
      // 雾幕缓慢起伏，主要由实况位置的地势决定哪里积雾。
      return .755 - .93 * r2 + .27 * broad + .45 * detail - edge;
    }
    if (kind === "RAIN") {
      // 风向、展宽程度和局部雨量共同形成片状或断续带状降雨。
      const band = y + .16 * Math.sin(3.4 * flow + phase) + .22 * broad;
      const showers = noise(flow * 1.8 + 5, 4 * b, seconds / 8);
      return .81 * (.756 - .46 * x * x - .95 * band * band * stretch
        + .4 * showers + .38 * bell(band / .32) + detail - edge);
    }
    // 云丘和对流核心各自生消、移动，在同一片底层天气中发展。
    const storm = kind === "STORM";
    let peak = 0;
    for (const p of peaks) {
      const t = p.phase + seconds * p.rate;
      const dx = x - p.x - .13 * Math.sin(t * .69);
      const dy = y - p.y - .12 * Math.cos(t * .87);
      const radius = p.radius * (storm ? .86 : 1.16);
      const strength = .58 + .42 * Math.sin(t);
      peak = Math.max(peak, strength * Math.exp(-(dx * dx + dy * dy) / (radius * radius)));
    }
    if (storm) {
      return .76 * (.679 - .58 * r2 + 1.09 * peak + .38 * broad + detail - edge);
    }
    return .78 * (.776 - .74 * r2 + .73 * peak + .38 * broad + detail - edge);
  };
}
