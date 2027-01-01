import { addIslands, mainland } from "./offshore";
import { SeededRandom } from "./SeededRandom";
import { coastline, extentKm, mix, texture } from "./terrainMath";

export const coastNames = {
  west: ["西岸", "West coast"],
  islands: ["群岛", "Archipelago"],
  peninsula: ["半岛", "Peninsula"],
  gulf: ["深水海湾", "Deep bay"],
  strait: ["海峡", "Strait"],
  transverse: ["南北海岸", "North / south coast"],
  twoSided: ["双侧沿海", "Two coasts"],
} as const;
export type CoastLayout = keyof typeof coastNames;

// 同一网络七个节点各取一种布局。场次的地貌细节仍来自各自的战场种子。
export function layoutFor(nodeSeed: string): CoastLayout {
  const node = /:C(\d+)-(\d+)$/.exec(nodeSeed);
  const random = new SeededRandom((node ? nodeSeed.slice(0, node.index) : nodeSeed) + ":COASTS:2");
  const order = Object.keys(coastNames) as CoastLayout[];
  for (let i = order.length - 1; i > 0; i--) {
    const j = random.integer(0, i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order[node ? (Number(node[1]) * 2 + Number(node[2])) % order.length : 0];
}

export type CoastVersion = 1 | 2;
export const currentCoastVersion: CoastVersion = 2;

export interface CoastMap {
  version: CoastVersion;
  layout: CoastLayout;
  /** 到最近海陆分界的近似有符号距离，陆地为正，海面为负。 */
  distance(x: number, y: number): number;
}

// 第一版七种布局仍供存档与复盘使用，新版复用其中四种大陆轮廓。
function landform(seed: string, layout: CoastLayout) {
  const random = new SeededRandom(seed + ":COAST-FORM");
  const flip = random.next() < .5;
  const bend = random.range(-45, 45);
  const phase = random.range(0, 2 * Math.PI);
  const west = coastline(seed);
  const islands = [
    [536, 178, 148, 138], [808, 347, 135, 163], [493, 539, 173, 146],
    [747, 800, 169, 148], [366, 866, 101, 82], [899, 89, 65, 52],
    [272, 294, 51, 63], [274, 732, 56, 43], [922, 594, 56, 46],
  ].map(([x, y, a, b]) => [x + random.range(-20, 20), y + random.range(-20, 20), a, b]);
  const { noise } = texture(seed + ":COAST-DETAIL");
  return (x: number, y: number) => {
    if (layout === "west") return x - west(y);
    const u = x + 39 * noise(x / 109, y / 137) + 16 * noise(x / 37, y / 29);
    const v = y + 43 * noise(y / 137, x / 123) + 15 * noise(y / 33, x / 29);
    const rough = 8 * noise(x / 12, y / 10) + 3.4 * noise(y / 4, x / 5);
    const axis = 500 + bend + 51 * Math.sin(v / 165 + phase);
    switch (layout) {
      case "islands": {
        let z = -Infinity;
        for (const [cx, cy, a, b] of islands) {
          const dx = (u - cx) / a, dy = (v - cy) / b;
          z = Math.max(z, (1 - dx * dx - dy * dy) * a / 2);
        }
        return z + rough;
      }
      case "peninsula": {
        const along = v - 500 - bend - 55 * Math.sin(u / 104 + phase);
        const neck = 93 + 34 * Math.cos(u / 79 + phase) - Math.abs(along);
        const tip = 132 - Math.hypot(u - 356, v - 500 - bend);
        return Math.max(u - 614, Math.min(neck, u - 358), tip) + rough;
      }
      case "gulf": {
        const dy = v - 500 - bend;
        const bay = (1 - ((u - 470) / 245) ** 2 - (dy / 209) ** 2) * 125;
        const inlet = Math.min(463 - u, 114 - Math.abs(dy + 27 * Math.sin(u / 96 + phase)));
        return Math.min(u - 241, -Math.max(bay, inlet)) + rough;
      }
      case "strait": return Math.abs(u - axis) - 139 - 24 * Math.sin(v / 98 + phase) + rough;
      case "transverse": return (flip ? 1000 - v : v) - 351 - bend - 65 * Math.sin(u / 179 + phase) + rough;
      case "twoSided": return 207 + 45 * Math.cos(v / 121 + phase) - Math.abs(u - axis) + rough;
    }
  };
}

// 海岸由二维零等值线定义。两次八邻域扫描把隐式形状转成连续岸距，
// 防止同一行多个岛屿互相遮挡，并让海湾内外的浅水和陆坡使用相同边界。
const steps = 400, stride = steps + 1, unit = extentKm / steps;
const cache = new Map<string, CoastMap>();
export function coastMap(seed: string, layout: CoastLayout, version: CoastVersion = currentCoastVersion): CoastMap {
  const key = version + ":" + layout + ":" + seed;
  const saved = cache.get(key);
  if (saved) return saved;
  const form = version === 2 && (layout === "islands" || layout === "peninsula" || layout === "gulf")
    ? mainland(seed, layout) : landform(seed, layout);
  const values = new Float32Array(stride ** 2);

  for (let y = 0; y <= steps; y++) for (let x = 0; x <= steps; x++) {
    const i = y * stride + x;
    values[i] = form(x * unit, y * unit);
  }
  if (version === 2) addIslands(seed, layout, values, stride, shoreDistance(values));
  const map = { layout, version, distance: shoreDistance(values) };
  if (cache.size >= 8) cache.delete(cache.keys().next().value!);
  cache.set(key, map);
  return map;
}

function shoreDistance(values: Float32Array) {
  const distance = new Float32Array(values.length).fill(extentKm);
  for (let y = 0; y <= steps; y++) for (let x = 0; x <= steps; x++) {
    const i = y * stride + x;
    if (x) crossing(i, i - 1);
    if (y) crossing(i, i - stride);
  }
  function crossing(i: number, j: number) {
    const a = values[i], b = values[j];
    if ((a > 0) === (b > 0)) return;
    const d = unit * a / (a - b);
    distance[i] = Math.min(distance[i], d);
    distance[j] = Math.min(distance[j], unit - d);
  }
  const diagonal = unit * Math.SQRT2;
  for (const dir of [1, -1]) {
    for (let i = dir > 0 ? 0 : values.length - 1; i >= 0 && i < values.length; i += dir) {
      const next = i - dir * stride;
      const col = i % stride;
      let d = distance[i];
      if (col !== (dir > 0 ? 0 : steps)) d = Math.min(d, distance[i - dir] + unit);
      if (next >= 0 && next < values.length) {
        d = Math.min(d, distance[next] + unit);
        if (col) d = Math.min(d, distance[next - 1] + diagonal);
        if (col < steps) d = Math.min(d, distance[next + 1] + diagonal);
      }
      distance[i] = d;
    }
  }
  for (let i = 0; i < values.length; i++) if (values[i] <= 0) distance[i] *= -1;
  return (x: number, y: number) => {
    const u = Math.min(steps, Math.max(0, x / unit)), v = Math.min(steps, Math.max(0, y / unit));
    const col = Math.min(steps - 1, Math.floor(u)), row = Math.min(steps - 1, Math.floor(v));
    const a = row * stride + col, b = a + stride;
    return mix(mix(distance[a], distance[a + 1], u - col), mix(distance[b], distance[b + 1], u - col), v - row);
  };
}
