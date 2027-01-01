import { temperate, type Region } from "./region";
import { extentKm, mix, type Landscape } from "./landscape";

// 水文图只用于底图绘制。汇流量按上游面积（平方公里）计，水位是沿出口回溯的最低溢流高度。
export const spacing = 2;
export const side = extentKm / spacing + 1;
const count = side * side;
const unseen = -1, boundary = -2, channel = -3, enclosed = -4;
const offsets = [-1, 1, -side, side, -side - 1, -side + 1, side - 1, side + 1];
const streamArea = 360, branchArea = 1100, riverArea = 3400;
const xAt = (i: number) => (i % side) * spacing;
const yAt = (i: number) => Math.floor(i / side) * spacing;

// 网格节点位于采样点中心，边界只占半格，角点只占四分之一格。
function resetArea(area: Uint32Array) {
  area.fill(spacing * spacing);
  for (let i = 0; i < side; i++) {
    area[i] /= 2;
    area[count - side + i] /= 2;
    area[i * side] /= 2;
    area[i * side + side - 1] /= 2;
  }
}

// 用小顶堆从边界低点与既有主河道向内填洼；同一水位优先沿低谷前进。
function floodQueue(level: Float32Array, floor: Float32Array) {
  const heap = new Int32Array(count);
  let n = 0;
  const lower = (a: number, b: number) => level[a] < level[b] ||
    (level[a] === level[b] && floor[a] < floor[b]);
  function add(i: number) {
    let child = n++;
    while (child) {
      const parent = (child - 1) >> 1;
      if (!lower(i, heap[parent])) break;
      heap[child] = heap[parent];
      child = parent;
    }
    heap[child] = i;
  }
  function take() {
    const out = heap[0], last = heap[--n];
    let parent = 0;
    while (parent * 2 + 1 < n) {
      let child = parent * 2 + 1;
      if (child + 1 < n && lower(heap[child + 1], heap[child])) child++;
      if (!lower(heap[child], last)) break;
      heap[parent] = heap[child];
      parent = child;
    }
    heap[parent] = last;
    return out;
  }
  return { add, take };
}

// 斜面取八邻域最大降坡。平坦洼地只沿原有的出队顺序排水，杜绝环流。
function downslope(i: number, level: Float32Array, fallback: number) {
  let best = 0, choice = fallback;
  for (let d = 0; d < offsets.length; d++) {
    const j = i + offsets[d];
    const slope = (level[i] - level[j]) * (d < 4 ? 1 : Math.SQRT1_2);
    if (slope > best) { best = slope; choice = j; }
  }
  return choice;
}

function flood(field: Landscape) {
  const floor = new Float32Array(count);
  const level = new Float32Array(count);
  const next = new Int32Array(count).fill(unseen);
  const order = new Int32Array(count);
  const area = new Uint32Array(count);
  resetArea(area);
  const queue = floodQueue(level, floor);
  // 边界与干流都是已知出口。为斜向河段覆盖相邻两行之间经过的所有网格。
  for (let row = 0; row < side; row++) {
    const y = row * spacing;
    const river = field.water?.channel(y);
    const coast = field.shore?.(y) ?? -1;
    const a = river ? field.water!.channel(y - spacing / 2).x : -1;
    const b = river ? field.water!.channel(y + spacing / 2).x : -1;
    for (let col = 0; col < side; col++) {
      const i = row * side + col, x = col * spacing;
      floor[i] = field.elevation(x, y);
      if (river && x >= Math.min(a, b, river.x) - spacing / 2 && x <= Math.max(a, b, river.x) + spacing / 2) {
        next[i] = channel;
        level[i] = mainBed(y);
      } else if (x <= coast || (field.coast && field.coast.distance(x, y) <= 0) || !col || !row || row === side - 1 || col === side - 1) {
        next[i] = boundary;
        level[i] = floor[i];
      } else continue;
      queue.add(i);
    }
  }
  for (let k = 0; k < count; k++) {
    const i = order[k] = queue.take();
    const x = i % side;
    for (const offset of offsets) {
      const j = i + offset;
      if (j < 0 || j >= count || next[j] !== unseen || Math.abs(j % side - x) > 1) continue;
      level[j] = Math.max(floor[j], level[i]);
      next[j] = i;
      queue.add(j);
    }
  }
  // 最低溢流高度已经确定，沿反向顺序累计初始集水面积。
  for (let k = count - 1; k >= 0; k--) {
    const i = order[k];
    if (next[i] < 0) continue;
    next[i] = downslope(i, level, next[i]);
    area[next[i]] += area[i];
  }
  return { floor, level, next, area };
}

type Drainage = ReturnType<typeof flood>;

interface Basin {
  bottom: number;
  outlet: number;
  cells: number[];
}

// 连通且具有相同溢流高度的洼地共享一个湖面，出口接回下游。
function basins({ floor, level, next, area }: Drainage) {
  const seen = new Uint8Array(count);
  const result: Basin[] = [];
  for (let i = 0; i < count; i++) {
    if (seen[i] || next[i] < 0 || level[i] <= floor[i]) continue;
    const cells = [i];
    seen[i] = 1;
    let bottom = i, outlet = i;
    for (let k = 0; k < cells.length; k++) {
      const p = cells[k];
      if (floor[p] < floor[bottom]) bottom = p;
      if (area[p] > area[outlet]) outlet = p;
      for (const offset of offsets) {
        const j = p + offset;
        if (seen[j] || next[j] < 0 || level[j] !== level[p] || floor[j] >= level[j]) continue;
        cells.push(j);
        seen[j] = 1;
      }
    }
    if (cells.length >= 4 && level[i] - floor[bottom] > .18 && next[outlet] >= 0) result.push({ bottom, outlet, cells });
  }
  return result;
}

interface Lake {
  x: number;
  y: number;
  area: number;
  elevation: number;
  outlet: number;
}

// 不把全部数值洼地都变成水面。按深度、集水区与高程挑选分散的天然盆地。
function chooseLakes(flow: Drainage, valley: boolean, region: Region) {
  const { level, floor, area } = flow;
  const lakeCeiling = region.perennialStreams ? (valley ? 29 : 36) : 23;
  const candidates = basins(flow).map(({ cells, bottom, outlet }) => {
    const elevation = level[bottom], depth = elevation - floor[bottom];
    const size = cells.length * spacing * spacing;
    const x = xAt(bottom), y = yAt(bottom);
    const altitude = valley || !region.perennialStreams ? (20 - elevation) * .16 : (elevation - 20) * .05;
    const score = Math.log1p(area[outlet] / size) * .6 + Math.min(1, depth / 2) + altitude + Math.log(size) * .87;
    return { cells, bottom, score, x, y, elevation, outlet, area: size };
  }).filter(l => l.x > 24 && l.y > 24 && l.x < 976 && l.y < 976 && l.elevation < lakeCeiling)
    .sort((a, b) => b.score - a.score);
  const depth = new Float32Array(count).fill(-3);
  const lakes: Lake[] = [];
  function select(min: number, max: number, limit: number, separation: number) {
    for (const l of candidates) {
      if (l.area < min || l.area >= max || lakes.some(p => Math.hypot(p.x - l.x, p.y - l.y) < separation)) continue;
      if (l.cells.some(p => xAt(p) < 5 || xAt(p) > 995 || yAt(p) < 5 || yAt(p) > 995)) continue;
      const { x, y, area, elevation, outlet } = l;
      lakes.push({ x, y, area, elevation, outlet });
      for (const i of l.cells) {
        depth[i] = elevation - floor[i];
        for (const d of offsets) {
          const j = i + d;
          depth[j] = Math.max(depth[j], Math.min(0, elevation - floor[j]));
        }
      }
      if (--limit === 0) break;
    }
  }
  if (!region.perennialStreams) {
    // 只把少数相隔较远的小盆地作为绿洲水源。大洼地低于溢流口的部分留下盐壳。
    select(16, 72, valley ? 4 : 6, 155);
    const salt = new Float32Array(count);
    const flats: typeof candidates = [];
    for (const l of candidates) {
      if (l.area < 140 || l.area > 1500 || l.cells.some(i => depth[i] > -3)) continue;
      if (flats.some(p => Math.hypot(p.x - l.x, p.y - l.y) < 100)) continue;
      const low = floor[l.bottom];
      const rim = low + (l.elevation - low) * .65;
      for (const i of l.cells) salt[i] = Math.max(0, rim - floor[i]);
      flats.push(l);
      if (flats.length >= 12) break;
    }
    return { depth, lakes, salt };
  }
  // 只改变可蓄水盆地的选取密度，实际水位仍由溢流口决定。
  if (region.id === "tundra") {
    select(580, 3500, 7, 126);
    select(110, 580, 65, 52);
    select(16, 110, 280, 22);
  } else if (region.id === "steppe") {
    select(1100, 5800, 5, 195);
    select(68, 1100, 16, 85);
  } else if (region.id === "mediterranean") {
    select(140, 960, 5, 150);
    select(28, 140, 10, 85);
  } else {
    select(580, valley ? 2800 : 1900, valley ? 3 + candidates.length % 3 : 2 + candidates.length % 2, 155);
    select(114, 580, valley ? 13 : 8, 89);
    select(32, 114, valley ? 21 : 14, 50);
  }
  return { depth, lakes, salt: undefined };
}

interface Bend {
  y: number;
  length: number;
  direction: number;
  span: number;
}

export function bendAt(bend: Bend, y: number, riverX: number) {
  const t = (y - bend.y) / bend.length;
  if (Math.abs(t) > 1) return;
  const bow = Math.sqrt(1 - t * t);
  return {
    x: riverX + bend.direction * (2.8 + bow * bend.span),
    radius: bow * (.5 + .3 * Math.cos(4 * t)),
  };
}

// 主河道弯曲处的低岸保留断开的旧河湾，限定在谷底且避开仍然通水的河床。
function oldBends(field: Landscape) {
  const bends: Bend[] = [];
  if (!field.water) return bends;
  const { channel } = field.water;
  for (let y = 20; y < extentKm - 20; y += 2) {
    const x = channel(y).x;
    const bend = x - (channel(y - 9).x + channel(y + 9).x) / 2;
    if (Math.abs(bend) < 3.6) continue;
    const direction = Math.sign(bend);
    const span = Math.min(5, Math.abs(bend) * .8);
    const length = 4 + span * .72;
    const candidate = { y, direction, span, length };
    // 逐段复核整条旧河湾和两岸高程，不让一个低点把水面带到山坡上。
    let low = Infinity, high = -Infinity;
    for (let j = -24; j <= 24; j++) {
      const row = y + j / 24 * length;
      const river = channel(row);
      const point = bendAt(candidate, row, river.x);
      if (!point) continue;
      if ((Math.abs(point.x - river.x) - point.radius) * river.normal < river.width / 2 + .3) {
        high = Infinity;
        break;
      }
      for (const dx of [-point.radius, 0, point.radius]) {
        const h = field.elevation(point.x + dx, row);
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
    }
    if (high > 9.4 || high - low > 1.65) continue;
    bends.push(candidate);
    y += 48;
  }
  return bends;
}

// 初次填洼只用于寻找天然盆地及溢流口。非湖区不能借此越过高分水岭。
// 保留深盆地内的原始坡向，局部缓坡允许有限下切。所有高度均为游戏相对值。
export function drainage(field: Landscape) {
  const flow = flood(field);
  const region = field.region ?? temperate;
  const { depth, lakes, salt } = chooseLakes(flow, !!field.water, region);
  const { floor, level, next, area } = flow;
  const cut = field.water ? 1.85 : 2.25;
  for (let i = 0; i < count; i++) {
    if (depth[i] <= 0) level[i] = Math.min(level[i], floor[i] + cut);
  }
  const inlets = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (next[i] < 0) continue;
    if (level[i] > floor[i] && depth[i] <= 0) {
      // 在新的坡面上重新选取流向，保留等高面中已有的无环路径。
      next[i] = downslope(i, level, level[next[i]] <= level[i] ? next[i] : enclosed);
    }
    if (next[i] >= 0) inlets[next[i]]++;
  }

  // 重新分配流向后按入度排序，确保两条支流都到达后再处理汇合点。
  const order = new Int32Array(count);
  let end = 0;
  for (let i = 0; i < count; i++) {
    if (!inlets[i]) order[end++] = i;
  }
  for (let k = 0; k < end; k++) {
    const i = order[k], j = next[i];
    if (j < 0) continue;
    if (!--inlets[j]) order[end++] = j;
  }
  if (end !== count) throw new Error("水系流向存在环路");
  // 向上游回溯最近的固定水面。低于下游湖口的相邻洼地保留内流，不能反向抽低湖面。
  const bed = new Float32Array(count).fill(-Infinity);
  for (let k = count - 1; k >= 0; k--) {
    const i = order[k], j = next[i];
    if (depth[i] > 0) bed[i] = level[i];
    else if (j === channel) bed[i] = mainBed(yAt(i));
    else if (j >= 0 && bed[j] > floor[i]) next[i] = enclosed;
    else if (j >= 0) bed[i] = bed[j];
  }

  // 顺流校正局部河床并重新累计汇水面积。校正仅用于卫星明暗，不修改雷达地表。
  resetArea(area);
  for (let i = 0; i < count; i++) {
    if (depth[i] <= 0 && next[i] !== channel) bed[i] = floor[i];
  }
  for (const i of order) {
    const j = next[i];
    if (j < 0) continue;
    // 水文网格跨过了一个原始采样点。检查河段中点，阻止越过格点之间的窄山脊。
    if (depth[i] <= 0) {
      const mid = field.elevation((xAt(i) + xAt(j)) / 2, (yAt(i) + yAt(j)) / 2);
      if (mid > bed[i] + cut) {
        next[i] = enclosed;
        continue;
      }
    }
    bed[j] = Math.min(bed[j], bed[i]);
    area[j] += area[i];
  }
  if (!region.perennialStreams) return { ...flow, lakes, depth, bed, salt };
  // 较大内流河只在真正的局部最低点蓄浅水，水面低于周围地面和每一个入水口。
  // 若河床已切穿高点或附近已有湖岸，沿用湿地着色，避免人为造湖。
  for (let i = 0; i < count; i++) {
    if (next[i] !== enclosed || area[i] < branchArea || depth[i] > -3 || floor[i] > 30) continue;
    let rim = floor[i] + .6;
    for (const d of offsets) {
      const j = i + d;
      rim = Math.min(rim, next[j] === i ? bed[j] : floor[j]);
    }
    if (rim - floor[i] <= .06) continue;
    const water = Math.fround(floor[i] + .8 * (rim - floor[i]));
    bed[i] = level[i] = water;
    depth[i] = water - floor[i];
    for (const d of offsets) depth[i + d] = Math.max(depth[i + d], water - floor[i + d]);
  }
  return { ...flow, lakes, depth, bed, salt };
}

export function mainBed(y: number) {
  return 3.8 - .7 * y / extentKm;
}

// 各级支流的物理宽度，单位为公里。不同底图各自处理不足一个像素的细线。
export const courseWidths = [.12, .23, .46, .84];

export interface Course {
  tier: number;
  points: number[];
}

// 双向扫描近似计算与水源的距离，给漫滩、林地与耕地使用。
function distanceToWater(distance: Float32Array) {
  for (const dir of [1, -1]) {
    for (let j = 0; j < count; j++) {
      const i = dir > 0 ? j : count - j - 1;
      const x = i % side, up = i - dir * side;
      const left = x - dir >= 0 && x - dir < side;
      if (left) distance[i] = Math.min(distance[i], distance[i - dir] + spacing);
      if (up < 0 || up >= count) continue;
      distance[i] = Math.min(distance[i], distance[up] + spacing);
      if (left) distance[i] = Math.min(distance[i], distance[up - dir] + spacing * Math.SQRT2);
      if (x + dir >= 0 && x + dir < side) distance[i] = Math.min(distance[i], distance[up + dir] + spacing * Math.SQRT2);
    }
  }
}

function coursesFor(field: Landscape, flow: ReturnType<typeof drainage>) {
  const { next, area, depth, floor, bed } = flow;
  const incision = new Float32Array(count);
  const distance = new Float32Array(count).fill(80);
  const tier = new Int8Array(count).fill(-1);
  const sources = new Uint8Array(count);
  const courses: Course[] = [];
  // 山地保留数条独立水系，河谷以既有主河道为骨架。
  const region = field.region ?? temperate;
  const perennial = region.perennialStreams;
  const threshold = region.id === "rainforest" ? 132 : region.id === "plains" ? 260 :
    region.id === "mediterranean" ? 560 : region.id === "steppe" ? 840 : streamArea;
  const mouths: number[] = [];
  const donor = new Int32Array(count).fill(-1);
  for (let i = 0; i < count; i++) {
    const a = area[i];
    // 干谷仍保留汇流形状和冲刷阴影，只有常年水体提供灌溉水源。
    if (depth[i] > 0 || next[i] === channel || (perennial && a >= threshold)) distance[i] = 0;
    if (a < threshold) continue;
    const j = next[i];
    if (j < 0) {
      if (a >= riverArea && (!field.water || j === channel)) mouths.push(i);
    } else if (donor[j] < 0 || a > area[donor[j]]) donor[j] = i;
    if (next[i] !== channel) incision[i] = Math.max(0, floor[i] - bed[i]);
    if (j < 0 || (depth[i] > 0 && depth[j] > 0)) continue;
    tier[i] = a >= riverArea ? 2 : a >= branchArea ? 1 : 0;
    sources[j]++;
  }
  // 沿汇水量最大的上游回溯干流，同一水系不会因多个支流超过阈值而出现多条干流。
  mouths.sort((a, b) => area[b] - area[a]);
  for (const mouth of mouths.slice(0, field.water ? 1 : 3)) {
    for (let i = donor[mouth]; i >= 0 && area[i] >= riverArea; i = donor[i]) {
      if (tier[i] >= 0) tier[i] = 3;
    }
  }
  distanceToWater(distance);
  // 将同级单支河段串连起来。只平滑中间点，汇流点和入湖口保持共用坐标。
  const continuation = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const j = next[i];
    if (tier[i] >= 0 && sources[j] === 1 && tier[j] === tier[i]) continuation[j] = 1;
  }
  for (let i = 0; i < count; i++) {
    if (continuation[i] || tier[i] < 0) continue;
    const points = [xAt(i), yAt(i)];
    let p = i, j = next[p];
    while (continuation[j]) {
      const k = next[j];
      let x = (xAt(p) + 2 * xAt(j) + xAt(k)) / 4;
      let y = (yAt(p) + 2 * yAt(j) + yAt(k)) / 4;
      if (field.terrainVersion === "km-2" && depth[j] <= 0) {
        // 八向网格容易留下水平直线。只在缓坡内沿法线细化，不动汇流点、湖口及水文流向。
        const dx = xAt(k) - xAt(p), dy = yAt(k) - yAt(p);
        const shift = (.36 * Math.sin(x * .29 + y * .24) + .17 * Math.sin(y * .49 - x * .57))
          / (Math.hypot(dx, dy) * (1 + Math.abs(floor[k] - floor[p])));
        x -= dy * shift;
        y += dx * shift;
      }
      points.push(x, y);
      p = j;
      j = k;
    }
    const y = yAt(j);
    points.push(next[j] === channel ? field.water!.channel(y).x : xAt(j), y);
    courses.push({ tier: tier[i], points });
  }
  return { courses, distance, incision };
}

const cache = new WeakMap<Landscape, ReturnType<typeof buildWatershed>>();
function buildWatershed(field: Landscape) {
  const flow = drainage(field);
  const { lakes, depth, salt } = flow;
  const slope = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = i % side, y = Math.floor(i / side);
    const dx = flow.floor[i + Number(x < side - 1)] - flow.floor[i - Number(x > 0)];
    const dy = flow.floor[i + (y < side - 1 ? side : 0)] - flow.floor[i - (y ? side : 0)];
    slope[i] = Math.hypot(dx, dy) / (2 * spacing);
  }
  const bends = (field.region ?? temperate).perennialStreams ? oldBends(field) : [];
  return { ...coursesFor(field, flow), depth, floor: flow.floor, slope, lakes, salt, bends };
}

export function watershed(field: Landscape) {
  let map = cache.get(field);
  if (!map) {
    map = buildWatershed(field);
    cache.set(field, map);
  }
  return map;
}

type Network = ReturnType<typeof watershed>;

// 水深和距水源距离使用同一网格。亚公里岸线扰动只影响着色。
export function sampleWater(grid: Float32Array, x: number, y: number) {
  const u = x / spacing, v = y / spacing;
  const i = Math.min(side - 2, Math.floor(u)), j = Math.min(side - 2, Math.floor(v));
  const k = j * side + i;
  return mix(mix(grid[k], grid[k + 1], u - i), mix(grid[k + side], grid[k + side + 1], u - i), v - j);
}

// 岸线取相邻水格的真实溢流高度。不能把两公里网格间的陆地高度插值成水面。
export function lakeDepth(map: Pick<Network, "depth" | "floor">, x: number, y: number, height: number) {
  const approximate = sampleWater(map.depth, x, y);
  if (approximate <= -.8) return approximate;
  const i = Math.min(side - 2, Math.floor(x / spacing)) + Math.min(side - 2, Math.floor(y / spacing)) * side;
  const { depth, floor } = map;
  const wet = depth[i] > 0 ? i : depth[i + 1] > 0 ? i + 1 : depth[i + side] > 0 ? i + side : i + side + 1;
  if (depth[wet] <= 0) return -3;
  return Math.min(approximate + .22, floor[wet] + depth[wet] - height);
}

export function oldChannel(map: Network, y: number, riverX: number) {
  for (const bend of map.bends) {
    const point = bendAt(bend, y, riverX);
    if (point) return point;
  }
}
