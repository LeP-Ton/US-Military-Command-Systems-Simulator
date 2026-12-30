import { clamp, mix, type texture } from "@usaf/tactical-v2/geography/terrainMath";
import type { Region } from "@usaf/tactical-v2/geography/region";

// 高程与坡度均使用游戏相对值。低处近水缓坡适宜耕种，紧邻水体的饱和地带优先成为湿地。
export function coverAt(h: number, slope: number, distance: number, vegetation: number, valley: boolean) {
  const moisture = clamp(.44 + .39 * vegetation + .35 * clamp(1 - distance / 15) - .16 * slope);
  const lowland = clamp(((valley ? 23 : 19) - h) / 4);
  const flat = clamp((.34 - slope) * 5);
  const marsh = flat * clamp((4.5 + 1.35 * vegetation - distance) / 4)
    * clamp(((valley ? 21 : 16) - h) / 6) * clamp(.7 + moisture * .65);
  const crop = lowland * flat * clamp((21 - distance) / 12) * clamp(.76 + .95 * vegetation)
    * (1 - marsh) * clamp(h - 6.1);
  const forest = clamp((moisture - .3) * 3 + slope * .8) * clamp((32 - h) / 4);
  const rock = clamp((h - (valley ? 27 : 29)) / 6 + .87 * slope - .48 * vegetation);
  return { marsh, crop, forest, rock, moisture };
}

// 沙海偏向缓坡低地。距水按常年水体计算，干河床不能凭空产生绿洲或灌区。
export function desertCoverAt(h: number, slope: number, distance: number, variation: number, riverBank: boolean) {
  const alluvial = riverBank ? clamp((16 - h) / 5) : 0;
  const flat = clamp((.41 - slope) * 4);
  const reach = 5.5 + 1.7 * variation + alluvial * (7 + 4 * variation);
  const wet = clamp((reach - distance) / (3.5 + 2 * alluvial)) * clamp((25 - h) / 3);
  const green = wet * Math.max(flat, clamp((3.4 - distance) * .6));
  const crop = green * flat * clamp((distance - .7) * .8) * clamp(.86 + .43 * variation) * (.4 + .6 * alluvial);
  const sand = clamp((28 - h) / 11 + .43 * variation) * clamp((.46 - slope) * 3.4) * (1 - green);
  const rock = clamp((h - 24) / 9 + 1.2 * slope - .23 * variation) * (1 - green);
  return { green, crop, sand, rock };
}

// 按地段旋转耕地，田宽约 0.42～1.06 km、田长约 0.75～1.85 km。
// 较大的灌区使用相近的色调，全图缩小时仍能看出连片农田。
export function farmland(x: number, y: number, sample: (x: number, y: number) => number) {
  const u = x * .92 + y * .39, v = y * .92 - x * .39;
  const a = Math.floor(u / 8), b = Math.floor(v / 11);
  const angle = sample(a, b);
  const s = (u + v * angle * .6) / (.74 + angle * .32);
  const t = (v - u * angle * .6) / (1.3 + .55 * sample(b + 39, a));
  const i = Math.floor(s), j = Math.floor(t);
  const edge = Math.min(s - i, t - j);
  return .63 * sample(i + 54, j + 23) + .37 * sample(a + 41, b) - (edge < .054 ? .26 : 0);
}

// 区域尺度的湿度变化决定林地和裸地边界，小尺度的纹理只表现树冠、土壤及田块。
// 高山与干旱地带沿用各自的林线、岩层和沙地着色；这里处理其余五类覆盖物。
type CoverId = Exclude<Region["id"], "temperate" | "arid" | "desert">;

export function regionalCover(
  id: CoverId, x: number, y: number, h: number, slope: number, distance: number,
  variation: number, broad: number, grain: number, sample: ReturnType<typeof texture>["sample"],
) {
  const low = clamp((20 - h) / 8);
  const flat = clamp((.34 - slope) * 4.8);
  const bank = clamp(1 - distance / 12);
  const wet = clamp(.32 + .37 * broad + .23 * variation + .51 * bank + .19 * low);
  const tint = 10 * variation + 9 * grain;
  let r: number, g: number, b: number;
  switch (id) {
    case "plains": {
      // 平原农业成片延伸，较陡的丘陵和潮湿的河岸保留林带。
      const crop = flat * clamp(low * 1.5 + .16 * variation) * clamp(1.15 - .46 * broad)
        * clamp(.56 * distance + .3 * variation);
      const field = crop > 0 ? clamp(.51 + .57 * farmland(x, y, sample) + .22 * broad) : 0;
      const trees = clamp(.15 + .75 * wet + .33 * variation + .46 * bank);
      r = mix(143 - 99 * trees + tint, 68 + 131 * field + .34 * tint, crop);
      g = mix(136 - 49 * trees + tint, 99 + 77 * field + .27 * tint, crop);
      b = mix(80 - 22 * trees + tint, 43 + 57 * field + .22 * tint, crop);
      break;
    }
    case "mediterranean": {
      // 浅色石灰岩、常绿灌丛与干燥河谷中的耕地交错。
      const scrub = clamp(1.34 * wet + .21 * variation - .22);
      const stone = clamp((h - 22) / 8 + .81 * slope - .28 * variation);
      const farm = flat * clamp((19 - h) / 6) * clamp(wet * 1.45) * clamp(.2 * distance);
      const field = farm > 0 ? farmland(x, y, sample) * 67 : 0;
      r = mix(mix(181 - 121 * scrub, 183, stone), 160 + field, farm) + tint;
      g = mix(mix(150 - 66 * scrub, 165, stone), 138 + .6 * field, farm) + tint;
      b = mix(mix(98 - 46 * scrub, 140, stone), 72 + .35 * field, farm) + tint;
      break;
    }
    case "rainforest": {
      // 水浸森林沿低地河网变暗，高地的林冠保留连续斑块，避免泛铺农田。
      const flood = low * flat * bank;
      const canopy = 17 * broad + 12 * variation + 14 * grain;
      const clearing = clamp((variation + .68 * broad - 1.34) * 2) * flat;
      r = 38 + .83 * canopy + 47 * clearing - 12 * flood;
      g = 86 + canopy + 18 * clearing - 18 * flood + .43 * (h - 12);
      b = 45 + .49 * canopy + 19 * flood + .52 * (h - 12);
      break;
    }
    case "steppe": {
      // 开阔草原由浅黄的干草地过渡到沿湖草甸，台地陡坡露出岩土。
      const meadow = clamp(.38 + .46 * broad + .23 * variation + .51 * bank - .18 * slope);
      const rock = clamp((h - 29) / 6 + .45 * slope);
      r = mix(203 - 109 * meadow, 129, rock) + tint;
      g = mix(169 - 48 * meadow, 117, rock) + tint;
      b = mix(102 - 40 * meadow, 98, rock) + tint;
      break;
    }
    case "tundra": {
      // 低地泥炭湿地、锈色苔原和浅色地衣。积雪随后按局地雪线叠加。
      const bog = clamp(.65 * bank + .34 * wet + .26 * variation) * flat * low;
      const rust = clamp(.47 + .63 * broad + .19 * variation);
      r = mix(124 + 32 * rust, 53, bog) + tint;
      g = mix(125 - 33 * rust, 78, bog) + tint;
      b = mix(108 - 50 * rust, 74, bog) + tint;
      break;
    }
  }
  return { r, g, b };
}
