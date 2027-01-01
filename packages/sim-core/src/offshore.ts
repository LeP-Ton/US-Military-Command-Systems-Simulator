import { SeededRandom } from "./SeededRandom";
import { clamp, extentKm, texture } from "./terrainMath";
import type { CoastLayout } from "./littoral";

// 先塑造连续大陆。半岛沿斜向山脊伸出，海湾由水道及两条支湾切入陆地。
export function mainland(seed: string, layout: CoastLayout) {
  const random = new SeededRandom(seed + ":HEADLANDS");
  const { noise } = texture(seed + ":INLETS");
  const sign = random.pick([-1, 1]);
  const offset = random.range(-38, 38), phase = random.range(0, Math.PI * 2);
  const reach = random.range(238, 319);
  const tilt = random.range(.32, .65);
  return (x: number, y: number) => {
    const u = x + 46 * noise(x / 130, y / 95) + 17 * noise(x / 35, y / 48);
    const v = y + 37 * noise(y / 110, x / 146) + 14 * noise(y / 32, x / 31);
    const detail = 11 * noise(u / 16, v / 22) + 5 * noise(x / 8, y / 7) + 2.5 * noise(y / 3, x / 4);
    const coast = u - 67 * Math.sin(v / 147 + phase) - 49 * noise(u / 122, v / 72);
    if (layout === "islands") return coast - 620 - offset + 42 * noise(u / 63, v / 39) + detail;
    if (layout === "peninsula") {
      const length = u - reach;
      // 岬角在接近末端时转向，外侧保留突出的岩脊和内凹小湾。
      const hook = 83 * clamp(1 - length / 158) ** 2;
      const axis = 500 + offset + sign * (tilt * (480 - u) + 48 * Math.sin(u / 92 + phase) - hook);
      const width = 24 + .34 * length + 27 * Math.sin(length / 48) + 15 * noise(u / 22, v / 62);
      const spine = Math.min(length, width - Math.abs(v - axis) + 16 * noise(u / 48, v / 37));
      const branch = Math.min(u - 396, 12 + .23 * (u - 396) - Math.abs(v - axis + sign * (580 - u)));
      return Math.max(coast - 620, spine, branch) + detail;
    }
    const dy = sign * (v - 500 - offset);
    const channel = 154 + 44 * Math.sin(u / 122 + phase) - Math.abs(dy - 45 * Math.sin(u / 98 + phase));
    const inlet = Math.min(channel, 686 - u - .5 * Math.abs(dy));
    const north = Math.min(u - 352, 736 - u, 98 - .16 * (u - 352) - Math.abs(dy - .82 * (u - 369)));
    const south = Math.min(u - 284, 622 - u, 83 - .14 * (u - 284) - Math.abs(dy + .98 * (u - 307)));
    return Math.min(coast - 303, -Math.max(inlet, north, south)) + detail;
  };
}

interface Island { x: number; y: number; length: number; width: number; angle: number }

// 岛链从实际近岸浅水中选址。大岛顺岸延伸，小岛沿其两端散布，始终留出海峡。
export function addIslands(seed: string, layout: CoastLayout, values: Float32Array, stride: number,
  mainlandDistance: (x: number, y: number) => number) {
  const random = new SeededRandom(seed + ":ISLETS");
  const { noise } = texture(seed + ":ISLAND-RIDGES");
  const unit = extentKm / (stride - 1);
  const islands: Island[] = [];
  const archipelago = layout === "islands";
  const westSea = archipelago || layout === "peninsula" || layout === "west";
  const count = archipelago ? random.integer(5, 7) : layout === "strait" ? 2 : random.integer(2, 4);

  function locate(length: number, width: number, parent?: Island) {
    let best = Infinity, choice: Island | undefined;
    const gap = parent ? random.range(18, 50) : random.range(28, archipelago ? 153 : 74);
    for (let k = 0; k < 320; k++) {
      const x = random.range(35, 965), y = random.range(35, 965);
      const offshore = -mainlandDistance(x, y);
      if (offshore < width + 18 || offshore > width + (archipelago ? 250 : 106)) continue;
      // 给主航道保留连续水面，支湾和外侧岬角仍可生成岛屿。
      if (layout === "gulf" && x < 575 && Math.abs(y - 500) < 88 + width) continue;
      if (layout === "strait" && (offshore > 68 || Math.abs(y - 500) < 220)) continue;
      if (layout === "transverse" && Math.abs(y - 500) > 322) continue;
      if (layout === "twoSided" && Math.abs(x - 500) > 340) continue;
      if (westSea && x < 195 + width) continue;
      const dx = mainlandDistance(x + 16, y) - mainlandDistance(x - 16, y);
      const dy = mainlandDistance(x, y + 16) - mainlandDistance(x, y - 16);
      const angle = (parent?.angle ?? Math.atan2(dx, -dy)) + random.range(-.62, .62);
      const marginX = width + (length - width) * Math.abs(Math.cos(angle));
      const marginY = width + (length - width) * Math.abs(Math.sin(angle));
      if (Math.min(x, 1000 - x) < marginX + 12 || Math.min(y, 1000 - y) < marginY + 12) continue;
      let cost = Math.abs(offshore - width - gap);
      if (parent) cost += 1.65 * Math.hypot(x - parent.x, y - parent.y);
      for (const other of islands) {
        const a = x - other.x, b = y - other.y;
        const along = Math.abs(a * Math.cos(other.angle) + b * Math.sin(other.angle));
        const across = Math.abs(b * Math.cos(other.angle) - a * Math.sin(other.angle));
        if ((along / (other.length + width + 14)) ** 2 + (across / (other.width + width + 14)) ** 2 < 1) {
          cost = Infinity;
          break;
        }
      }
      if (cost < best) { best = cost; choice = { x, y, length, width, angle }; }
    }
    if (choice) islands.push(choice);
    return choice;
  }

  for (let i = 0; i < count; i++) {
    const length = archipelago ? random.range(65, 132) : layout === "strait" ? random.range(30, 51) : random.range(45, 83);
    const width = length * random.range(.34, .62);
    const island = locate(length, width) ?? locate(39, 19);
    if (!island) continue;
    const satellites = random.integer(1, archipelago ? 4 : 2);
    for (let j = 0; j < satellites; j++) {
      const size = random.range(14, Math.min(46, island.length * .64));
      locate(size, size * random.range(.41, .73), island);
    }
  }

  // 只计算每条岛脊附近的格点。沿主轴改变弯曲、宽度与岩岸细节，避免圆形岛屿重复排列。
  for (const { x, y, length, width, angle } of islands) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const radius = length * 1.45;
    for (let j = Math.max(0, Math.floor((y - radius) / unit)); j <= Math.min(stride - 1, (y + radius) / unit); j++) {
      for (let i = Math.max(0, Math.floor((x - radius) / unit)); i <= Math.min(stride - 1, (x + radius) / unit); i++) {
        const a = i * unit, b = j * unit;
        const gap = -mainlandDistance(a, b) - 13;
        if (gap <= 0) continue;
        const p = ((a - x) * c + (b - y) * s) / length;
        const q = ((b - y) * c - (a - x) * s) / width;
        const ridge = q + .54 * noise(2.3 * p + x, y) + .23 * noise(a / 18, b / 15);
        const taper = 1 - Math.abs(p) ** 1.65;
        const edge = .35 * noise(a / 23, b / 19) + .21 * noise(a / 9, b / 8) + .11 * noise(a / 4, b / 3);
        const d = width * (taper - Math.abs(ridge) + edge * clamp(1.5 - Math.abs(p)));
        const k = j * stride + i;
        values[k] = Math.max(values[k], Math.min(d, gap));
      }
    }
  }
}
