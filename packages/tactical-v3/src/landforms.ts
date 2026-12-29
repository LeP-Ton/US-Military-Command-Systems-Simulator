import { SeededRandom } from "@usaf/sim-core";
import type { Region } from "./region";
import { clamp, extentKm, mix, smooth, texture } from "./terrainMath";

const ramp = (v: number) => smooth(clamp(v));
const belt = (d: number, radius: number) => ramp(1 - Math.abs(d) / radius);
type Noise = ReturnType<typeof texture>["noise"];

// 先确定贯穿战场的集水谷，再在其内部刻出河曲。宽谷可以有大回弯，峡谷受谷壁约束。
function trunk(seed: string, region: Region) {
  const random = new SeededRandom(seed + ":BASIN");
  const { noise } = texture(seed + ":CHANNELS");
  const shift = random.range(-76, 76), tilt = random.range(-.32, .32);
  const phase = random.range(0, 6.28), period = random.range(104, 165);
  const broad = region.id === "rainforest" || region.id === "plains";
  const widthScale = region.id === "rainforest" ? 1.48 : region.id === "tundra" ? .82 : 1;
  const axis = (y: number) => 500 + shift + tilt * (y - 500) + 87 * Math.sin(y / period + phase)
    + 42 * noise(y / 98, 11);
  const curve = (y: number) => axis(y) + (broad ? 26 : 12) * noise(y / 39, 24)
    + (broad ? 9 : 4.5) * noise(y / 14, 17) + 1.6 * noise(y / 5.5, 48) + .44 * noise(y / 2, 36);
  return {
    axis,
    channel(y: number) {
      const x = curve(y);
      const slope = (curve(y + .22) - curve(y - .22)) / .44;
      const width = widthScale * (.92 + .29 * noise(y / 48, 42) + .16 * noise(y / 6, 43) + .07 * noise(y / 1.2, 45));
      return { x, normal: 1 / Math.hypot(1, slope), width };
    },
  };
}

// 山前与平原共用一条弯曲的构造轴，地貌由距轴距离、沿轴位置及区域沉降共同决定。
// 大尺度边界不跟随纹理像素或缩放变化。细小的切沟只在实际隆起的地段增强。
function relief(seed: string, region: Region, valley: boolean, noise: Noise) {
  const random = new SeededRandom(seed + ":OROGENY");
  const angle = random.range(-Math.PI, Math.PI);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const offset = random.range(-110, 110), phase = random.range(-2.4, 2.4);
  const arc = random.range(55, 145);
  const outcrop = valley ? .48 : 1;
  return (x: number, y: number) => {
    const a = (x - 500) * cos - (y - 500) * sin, b = (x - 500) * sin + (y - 500) * cos;
    const basin = noise(x / 226, y / 208);
    const hill = noise(x / 77 + 32, y / 73);
    const warp = 45 * noise(x / 118, y / 143 + 39) + 9 * noise(x / 34, y / 29);
    const u = a - offset + arc * Math.cos(phase + b / 263) + warp;
    const v = b + 54 * noise(a / 122, b / 145) + 9 * hill;
    const fold = noise(u / 59, v / 104);
    const spur = noise(u / 22, v / 42);
    const edge = Math.abs(.83 * spur + .62 * noise(y / 14, x / 11)
      + .37 * noise(x / 5.2, y / 6) + .19 * noise(v / 2.3, u / 2.8));
    const ridge = .4 - edge;
    const plain = 12 + basin * 2.4 + hill * 1.1 + .47 * fold + .21 * ridge;
    // 支脉中段留出鞍部。F-117 在开阔地域也能找到局部高地，低地不铺满山纹。
    const spurMask = belt(u + 174 - 40 * hill, 93) * belt(v, 366);
    const upland = outcrop * spurMask * (14 + 4 * fold + 4 * ridge);
    switch (region.id) {
      case "temperate": {
        const axis = belt(u, 241 + 58 * hill);
        const flank = belt(u - 264, 146) * ramp(.46 + basin + .5 * fold);
        return plain + (axis + .66 * flank) * (26 + 7 * hill + 7 * fold + 12 * ridge)
          + .56 * upland + 2.2 * fold + 1.3 * ridge;
      }
      case "plains": {
        // 连片低地只在盆地外缘抬升，田区之间仍有很缓的分水岭。
        const rim = ramp((u - 120) / 256 + .42 * hill);
        return plain + rim * (10 + 4.5 * fold + 3.4 * ridge) + upland + .36 * spur;
      }
      case "desert": {
        // 沙海与砾石平原构成主体，山地集中在一侧，间以断续的孤山和台缘。
        const mountain = belt(u - 255, 130 + hill * 36) * ramp(1.3 - Math.abs(v) / 490 + .39 * basin);
        const mesa = ramp((fold + .38 * hill + .15 * spur - .39) * 1.28);
        return plain + 2.7 + 2.4 * basin + mountain * (15 + 5 * fold + 7 * ridge)
          + .62 * upland + mesa * (2.6 + 1.7 * ridge);
      }
      case "arid": {
        const strike = u + 13 * spur + 15 * noise(u / 46, v / 72);
        const chain = belt(u, 465) + .38 * belt(u + 408, 155);
        const ribs = ramp(.46 + .52 * Math.cos(strike / 17) + .36 * fold);
        return plain + 2.8 + chain * (6 + 15 * ribs + 6.2 * fold + 6 * ridge)
          + .48 * upland + 2 * hill + 1.2 * ridge;
      }
      case "mediterranean": {
        const hills = ramp(.51 + .7 * fold + .36 * hill + .28 * basin);
        return plain + hills * (8 + 3 * spur + 3 * ridge)
          + belt(u - 92, 172) * (9 + 4 * hill + 4 * ridge) + .56 * upland;
      }
      case "rainforest": {
        const divide = ramp((Math.abs(u) - 87) / 260 + .44 * hill + .43 * basin);
        return plain - .6 + divide * (14 + 5 * fold + 4 * ridge)
          + .73 * upland + .46 * spur + .31 * ridge;
      }
      case "steppe": {
        const shelf = ramp(2.6 * (basin + .5 * hill - .12));
        const escarpment = belt(u + 49, 132) * ramp(.56 + hill);
        return plain + 6 + 5 * shelf + 1.8 * fold + .68 * ridge + .54 * upland
          + escarpment * (11 + 4 * fold + 4 * ridge);
      }
      case "tundra": {
        const cap = ramp((u - 24) / 234 + .36 * hill);
        const hollows = noise(x / 12, y / 11);
        return plain + cap * (11 + 3 * fold + 3 * ridge) + .74 * upland
          + 1.1 * hollows + .68 * ridge + .84 * spur;
      }
    }
  };
}

export function regionalGrid(seed: string, region: Region, valley: boolean) {
  const { noise } = texture(seed + ":LANDFORMS");
  const height = relief(seed, region, valley, noise);
  const stride = extentKm + 1;
  const grid = new Float32Array(stride * stride);
  const water = valley ? trunk(seed, region) : undefined;
  const width = region.id === "rainforest" ? 114 : region.id === "plains" ? 98 :
    region.id === "desert" || region.id === "arid" ? 45 : 65;
  for (let y = 0; y <= extentKm; y++) {
    const river = water?.channel(y);
    const axis = water?.axis(y) ?? 0;
    const bend = noise(y / 82, 27);
    const side = noise(y / 51, 56);
    for (let x = 0; x <= extentKm; x++) {
      let z = Math.max(8.4, height(x, y));
      if (river) {
        // 两岸冲积带可以独立收窄或展宽。靠近河心的窄槽随曲流移动，远处谷壁保持连续。
        const d = Math.abs(x - river.x);
        const bank = width * (1 + .3 * bend + .34 * Math.sign(x - axis) * side);
        // 宽谷依地势展开，不能将每个小河曲横向拉伸到两侧山坡。
        const apron = Math.abs(x - axis) - (width > 90 ? 29 : 16)
          + 12 * noise(x / 47, y / 48) + 3 * noise(x / 16, y / 17);
        const low = 7.35 + .83 * noise(x / 36, y / 43) + .35 * noise(x / 12, y / 15)
          + .15 * noise(x / 5, y / 6) + .019 * d - 2.45 * Math.exp(-d * d / 3);
        z = mix(low, z, ramp(apron / bank) * ramp((d - 4) / 27));
      }
      grid[y * stride + x] = z;
    }
  }
  return { grid, water };
}
