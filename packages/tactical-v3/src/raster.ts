import { coastalProfile } from "@usaf/tactical-v2/geography/coast";
import { clamp, extentKm, mix, texture, type Landscape } from "@usaf/tactical-v2/geography/landscape";
import { temperate } from "@usaf/tactical-v2/geography/region";
import { coverAt, desertCoverAt, farmland, regionalCover } from "./ecology";
import { lakeDepth, mainBed, oldChannel, sampleWater, watershed } from "@usaf/tactical-v2/geography/hydrology";
import { paintCourses } from "./waterways";

export const resolution = 3840;

// 三行滚动计算坡向和阴影，避免为三幅 3840² 浮点中间图分配内存。
// 分段生成也允许禁用后台线程的浏览器在绘制批次之间响应输入。
export function* rasterRows(field: Landscape, seed: string, valley: boolean, size: number, pixels: Uint8ClampedArray) {
  const { sample, noise } = texture(seed + (valley ? ":VALLEY" : ":RIDGES"));
  const { water, region = temperate } = field;
  const { id } = region;
  const arid = id === "desert" || id === "arid";
  const regional = field.terrainVersion === "km-2";
  const contrast = id === "rainforest" ? .31 : id === "tundra" ? .5 : .43;
  const map = field.sampleStep ? watershed(field) : undefined;
  const step = extentKm / size;
  const coast = field.shore && coastalProfile(field.shore);
  // 旧版温带在着色前直接读取插值，保留双精度，避免复盘像素取整变化。
  const Samples = regional || arid ? Float32Array : Float64Array;
  const band = () => ({
    heights: new Float32Array(size), relief: new Float32Array(size), cover: new Float32Array(size),
    slope: new Samples(size), distance: new Samples(size), climate: new Float32Array(size),
  });
  let previous = band(), row = band(), next = band();
  function prepare(j: number, target: ReturnType<typeof band>) {
    const y = j * step;
    const river = water?.channel(y);
    for (let i = 0; i < size; i++) {
      const x = i * step;
      const h = target.heights[i] = field.elevation(x, y);
      const broad = noise(x / 49, y / 48);
      const p = noise(x / 10 + 71, y / 10);
      const q = noise(y / 2.6, x / 3);
      const grain = sample(i, j);
      const u = x + p * 3.5 + q * .74, v = y + 1.8 * p + .33 * q;
      const coarse = noise((u + v) / 9, (v - u) / 5);
      const fine = noise(u / 1.85 + q, v / 2.6);
      const rock = Math.abs(coarse + .43 * fine + .21 * noise(u / .7, v / .9) + .046 * grain);
      let ground = map ? h - sampleWater(map.incision, x, y) : h;
      if (river) {
        const bank = Math.abs(x - river.x) * river.normal - river.width / 2;
        ground = mix(ground, mainBed(y), clamp(1 - bank / 1.25));
      }
      const slope = target.slope[i] = map ? sampleWater(map.slope, x, y) : 0;
      const distance = target.distance[i] = map ? sampleWater(map.distance, x, y) : 10;
      const climate = target.climate[i] = regional ? noise(u / 137 + 53, v / 124) + .39 * broad : 0;
      // 相对高度较高的台地也可以很平。山岩的细碎投影由真实坡度决定。
      const roughness = regional ? .026 + .58 * clamp((slope - .04) * 1.92) : .65 * clamp((h - 10) / 17) + .04;
      target.relief[i] = ground - (rock - .4) * roughness + .024 * q + .014 * grain;
      target.cover[i] = broad + .58 * p + .42 * q + .18 * grain;
      if (arid && map) {
        // 风成沙脊沿主风向延展，远离水源的缓坡更明显。
        const sea = regional ? clamp(.35 + 1.6 * climate + .22 * broad) : 1;
        const sand = sea * clamp((28 - h) / 10 + .35 * broad) * clamp((.4 - slope) * 4) * clamp((distance - 5) / 12);
        if (sand > 0) {
          const across = x * .81 + y * .59 + 6 * broad + 1.45 * p + .36 * q;
          const along = y * .81 - x * .59;
          const dunes = noise(across / 2.1, along / 9.6) + .38 * noise(across / .84, along / 5.2);
          target.relief[i] -= (regional ? .22 : .29) * sand * Math.abs(dunes);
        }
      }
    }
  }
  prepare(0, row);
  const horizon = new Float32Array(size);
  for (let j = 0; j < size; j++) {
    if (j < size - 1) prepare(j + 1, next);
    const y = j * step;
    const river = water?.channel(y);
    const coastRow = coast?.(y);
    const oxbow = river && map && oldChannel(map, y, river.x);
    const { heights, relief, cover } = row;
    for (let i = size - 1; i >= 0; i--) {
      const x = i * step, k = j * size + i;
      const h = heights[i], z = relief[i], veg = cover[i];
      const dx = (relief[i === size - 1 ? i : i + 1] - relief[i ? i - 1 : i]) / (2 * step);
      const dy = ((j === size - 1 ? z : next.relief[i]) - (j ? previous.relief[i] : z)) / (2 * step);
      const shade = i ? horizon[i - 1] - step * .47 : z;
      horizon[i] = Math.max(shade, z);
      const light = clamp((.55 + dx * .92 + dy * 1.18) / Math.sqrt(1 + 3.6 * (dx * dx + dy * dy)));
      const direct = light * (1 - .74 * clamp((shade - z) * 1.7));
      const slope = map ? row.slope[i] : Math.abs(dx) + Math.abs(dy);
      const distance = row.distance[i], climate = row.climate[i];
      const sun = regional ? mix(.57, direct, contrast + .41 * clamp(slope * 1.85)) : direct;
      const grain = sample(j + 34, i);

      const snowLine = id === "tundra" ? region.snowLine + 5.2 * (y / extentKm - .5) + climate * 3 : region.snowLine;
      const snow = valley && !regional ? 0 : clamp((h - snowLine + veg * 1.65 - (dx + dy) + (h - z) * 2) / 2.8);
      let r: number, g: number, b: number;
      if (arid) {
        // 砾石台地、含铁砂岩与浅色沙海沿地势过渡。相近高程的露岩共享岩层纹路。
        const bank = !!river && Math.abs(x - river.x) * river.normal < 25;
        const cover = desertCoverAt(h, slope, distance, veg, bank);
        const { green, crop, rock } = cover;
        const sand = regional ? cover.sand * clamp(.55 + 1.5 * climate) * (id === "arid" ? .43 : 1) : cover.sand;
        const strata = noise(h * 1.45 + veg, (x + y) / 44);
        const oxide = regional ? clamp(.31 + .28 * veg + .38 * climate + .21 * strata) : clamp(.45 + .6 * veg + .32 * strata);
        const lightRock = 29 * strata + 12 * veg + 11 * grain;
        r = mix(mix(177 + 13 * veg, 218 + 8 * veg, sand), 142 + lightRock, rock);
        g = mix(mix(145 - 32 * oxide, 184 - 30 * oxide, sand), 110 + lightRock - 13 * oxide, rock);
        b = mix(mix(107 - 38 * oxide, 131 - 41 * oxide, sand), 87 + lightRock - 18 * oxide, rock);
        if (regional) {
          // 沙海、淤积浅滩、砂岩与灰色砾石平原在大尺度上保持各自色块。
          const loose = 1 - rock;
          r += loose * (10 + 11 * sand) + (id === "arid" ? rock * 12 : 0);
          g += loose * (12 + 5 * sand - 13 * climate);
          b += loose * (16 - 13 * sand - 16 * climate);
        }
        const grit = 1 + grain * (regional ? .038 : .09 - .05 * sand) + (regional ? .028 : .07) * strata;
        r *= grit;
        g *= grit;
        b *= grit;
        if (map?.salt) {
          const salt = clamp(sampleWater(map.salt, x, y) * 2.7) * clamp(1.08 - slope * 1.48);
          r = mix(r, 226 + 10 * grain, salt);
          g = mix(g, 215 + 11 * grain, salt);
          b = mix(b, 187 + 13 * grain, salt);
        }
        if (green > 0) {
          const tone = clamp(.5 + farmland(x, y, sample) * .74);
          r = mix(mix(r, 54 + 12 * grain, green), 40 + 121 * tone, crop);
          g = mix(mix(g, 94 + 18 * grain, green), 76 + 91 * tone, crop);
          b = mix(mix(b, 54 + 9 * grain, green), 38 + 37 * tone, crop);
        }
        r = mix(r, 205, snow);
        g = mix(g, 202, snow);
        b = mix(b, 196, snow);
      } else if (id === "temperate") {
        const { moisture, forest, rock, marsh, crop } = coverAt(h, slope, distance, veg, valley);
        const stone = clamp(rock + .48 * (h - z));
        const canopy = 1 + .20 * grain + .09 * veg;
        r = mix(127 - 34 * moisture, 30, forest) * canopy;
        g = mix(114 + 8 * moisture, 62 + moisture * 16, forest) * canopy;
        b = mix(66, 47, forest) * canopy;
        if (crop > 0) {
          const tone = clamp(.5 + farmland(x, y, sample) * .64);
          r = mix(r, 60 + tone * 139, crop);
          g = mix(g, 81 + tone * 88, crop);
          b = mix(b, 40 + tone * 52, crop);
        }
        if (marsh > 0) {
          const reeds = clamp(.55 + noise(x / 2, y / 1.7) + .3 * grain);
          r = mix(r, 37 + reeds * 50, marsh);
          g = mix(g, 89 + reeds * 38, marsh);
          b = mix(b, 85 - reeds * 18, marsh);
        }
        const mineral = 125 + 18 * veg + 11 * grain;
        r = mix(mix(r, mineral + 9, stone), 183, snow);
        g = mix(mix(g, mineral + 1, stone), 192, snow);
        b = mix(mix(b, mineral - 12, stone), 198, snow);
      } else {
        const base = regionalCover(id, x, y, h, slope, distance, veg, climate, grain, sample);
        r = mix(base.r, 211, snow);
        g = mix(base.g, 219, snow);
        b = mix(base.b, 223, snow);
      }
      r *= .34 + sun * 1.09;
      g *= .43 + sun * .97;
      b *= .56 + sun * .8;
      if (map) {
        let waterDepth = lakeDepth(map, x, y, h);
        if (oxbow && h < 9.4) waterDepth = Math.max(waterDepth, oxbow.radius - Math.abs(x - oxbow.x));
        if (waterDepth > -.8) {
          const shore = waterDepth * (1 + .2 * noise(x / 3, y / 4) + .08 * noise(x / .9, y / .8) + .035 * grain);
          const depth = clamp(shore * .8);
          const glint = .08 * veg + .04 * grain;
          const edge = clamp(shore / (.06 + step * .14));
          const beach = clamp(1 + shore * 5.6) * .68;
          const glacial = id === "tundra" ? .85 : arid ? 0 : clamp((h - 20) / 10);
          r = mix(mix(r, 159, beach), 42 - 28 * depth + glint * 72, edge);
          g = mix(mix(g, 160, beach), 137 - 64 * depth + 14 * glacial + glint * 77, edge);
          b = mix(mix(b, 121, beach), 144 - 42 * depth + 17 * glacial + glint * 71, edge);
        }
      }
      if (valley && !river && h < 9.5) {
        // 旧版在途任务和历史复盘沿用原始宽河床。
        const depth = clamp((8.55 - h) / 1.55);
        const shore = clamp((9.02 - h) * 2);
        r = mix(r, 138 - 118 * depth, shore);
        g = mix(g, 146 - 66 * depth, shore);
        b = mix(b, 111 - 23 * depth, shore);
      }
      if (river) {
        const distance = Math.abs(x - river.x) * river.normal;
        const radius = river.width * .5;
        if (distance < radius + step + .5) {
          const depth = clamp((radius - distance) / .23);
          const bank = .57 * clamp((radius + .42 - distance) / .37);
          // 宽河段靠岸的浅水露出零散沙洲，中心始终通水。
          const shoal = clamp((noise(y / 3.6, 76) - .15) * 2) * clamp((radius - .47) * 7)
            * clamp(1 - Math.abs(distance - .29) * 8) * clamp(2 - 3 * step);
          const coverage = clamp((Math.max(radius, step * .65) - distance) / step + .5) * (1 - .88 * shoal);
          const silt = id === "rainforest" ? 1 : id === "plains" ? .38 : 0;
          r = mix(mix(r, 164, bank), 39 - depth * 25 + 112 * silt, coverage);
          g = mix(mix(g, 157, bank), 137 - depth * 35 + 31 * silt, coverage);
          b = mix(mix(b, 113, bank), 158 - depth * 42 - 31 * silt, coverage);
        }
      }
      const inland = field.coast?.distance(x, y);
      const d = inland === undefined ? coastRow?.distance(x) : Math.abs(inland);
      const sea = inland === undefined ? coastRow && x < coastRow.x : inland <= 0;
      if (d !== undefined && (sea || d < 3)) {
        // 沿用陆地的地域、植被和纹理采样，按气候调整沙岸与岩岸比例，浪花只占岸边少量像素。
        const sediment = clamp(.46 + .52 * climate + .36 * veg + (arid ? .23 : id === "tundra" ? -.28 : 0));
        if (sea) {
          const swell = noise(x / 57, y / 41) + .3 * veg;
          const ripple = noise(x / 4 + y / 3, y / 1.2) * 2 + 2.6 * grain;
          const shelf = clamp(1 - d / 96) ** (3.8 - 1.2 * swell);
          const shoal = clamp(1 - d / (6 + 20 * sediment)) ** 2;
          const foam = clamp(1 - d / (.45 + step * .52)) * (.67 + .25 * grain);
          const glint = 4 * swell + ripple;
          r = 9 + 9 * shelf + (15 + 39 * sediment) * shoal + 105 * foam + .58 * glint;
          g = 42 + 49 * shelf + 47 * shoal + 50 * foam + glint;
          b = 64 + 44 * shelf + 32 * shoal + 35 * foam + glint;
        } else {
          const sand = clamp(1 - d / (.38 + 2.4 * sediment)) * (.68 + .18 * grain);
          r = mix(r, 126 + 80 * sediment, sand);
          g = mix(g, 134 + 57 * sediment, sand);
          b = mix(b, 118 + 32 * sediment, sand);
        }
      }
      pixels[4 * k] = 4 + r * .84;
      pixels[4 * k + 1] = 10 + g * .87;
      pixels[4 * k + 2] = 14 + b * .92;
      pixels[4 * k + 3] = 255;
    }
    [previous, row, next] = [row, next, previous];
    if (j % 16 === 15) yield;
  }
  if (map) paintCourses(map.courses, size, pixels, region);
}

export function renderSatellite(...args: Parameters<typeof rasterRows>) {
  for (const _ of rasterRows(...args)) { /* 离屏单次绘制 */ }
}
