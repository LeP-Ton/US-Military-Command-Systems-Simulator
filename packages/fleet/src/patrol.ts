import { currentCoastVersion, type CoastVersion, coastMap, mix, SeededRandom, type CoastLayout, type CoastMap } from "@usaf/sim-core";
import type { Vector2 } from "@usaf/tactical";

export const patrolPeriod = 1_200_000;
const samples = 256;
const tau = 2 * Math.PI;
const cache = new Map<string, ReturnType<typeof buildPatrol>>();

// 逐断面寻找有回旋余量的水道，按上一断面限制横移。海湾往内海航行，
// 海峡沿中间水道，双侧沿海任选一侧，南北海岸按实际海面选择北或南。
function channel(map: CoastMap, random: SeededRandom) {
  const { layout, distance } = map;
  const horizontal = layout === "gulf" || layout === "transverse";
  const point = (a: number, b: number) => horizontal ? { x: a, y: b } : { x: b, y: a };
  const far = layout === "transverse" ? distance(500, 100) > 0 : layout === "twoSided" && random.next() < .5;
  const middle = layout === "strait" || layout === "gulf";
  const preferred = middle ? 500 : far ? 873 : 127;
  const center = (layout === "gulf" ? 322 : 500) + random.range(-32, 32);
  const span = random.range(182, 225);
  const stations: number[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = center + span * (i / 4 - 1);
    const previous = stations[i - 1] ?? preferred;
    let best = -Infinity, station = preferred;
    for (let b = 74; b <= 926; b += 4) {
      const p = point(a, b);
      const space = Math.min(-distance(p.x, p.y), b, 1000 - b, 165);
      const score = space - .28 * Math.abs(b - previous) - .11 * Math.abs(b - preferred);
      if (score > best) { best = score; station = b; }
    }
    stations.push(station);
  }
  // 均匀三次样条平滑断面间的转向，横向往返在两端自然合拢。
  function axis(a: number) {
    const t = 4 + 4 * (a - center) / span;
    const i = Math.floor(t), v = t - i, u = 1 - v;
    const s = (k: number) => stations[Math.max(0, Math.min(8, k))];
    return (s(i - 1) * u ** 3 + s(i) * (4 - 6 * v ** 2 + 3 * v ** 3)
      + s(i + 1) * (4 - 6 * u ** 2 + 3 * u ** 3) + s(i + 2) * v ** 3) / 6;
  }
  const width = random.range(36, 57), direction = random.pick([-1, 1]);
  for (const factor of [1, .84, .65, .46]) {
    const points = Array.from({ length: samples }, (_, i) => {
      const t = i * tau / samples;
      const a = center - span * factor * Math.cos(t);
      return point(a, axis(a) + direction * width * factor * Math.sin(t));
    });
    if (safe(map, points)) return points;
  }
  // 狭窄或曲折的水道无法完整通行时，在同一侧的开阔水面内回旋。
  let anchor = point(center, preferred), radius = 0;
  for (let a = 150; a <= 850; a += 15) for (let b = 90; b <= 910; b += 15) {
    if (Math.abs(b - preferred) > 165) continue;
    const p = point(a, b), r = Math.min(a, b, 1000 - a, 1000 - b, -distance(p.x, p.y));
    if (r > radius) { radius = r; anchor = p; }
  }
  const points = Array.from({ length: samples }, (_, i) => {
    const delta = point(-radius * .64 * Math.cos(i * tau / samples), radius * .33 * Math.sin(i * tau / samples));
    return { x: anchor.x + delta.x, y: anchor.y + delta.y };
  });
  if (!safe(map, points)) throw new Error("未找到可供舰艇巡航的连续水域");
  return points;
}

function safe(map: CoastMap, points: Vector2[]) {
  return points.every(({ x, y }, i) => {
    const next = points[(i + 1) % points.length];
    const buffer = 31 + Math.hypot(next.x - x, next.y - y);
    return Math.min(x, y, 1000 - x, 1000 - y, -map.distance(x, y)) > buffer;
  });
}

function buildPatrol(seed: string, layout: CoastLayout, version: CoastVersion) {
  const points = channel(coastMap(seed, layout, version), new SeededRandom(seed + ":PATROL"));
  const lengths = [0];
  const at = (i: number) => points[(i + samples) % samples];
  for (let i = 0; i < samples; i++) {
    lengths.push(lengths[i] + Math.hypot(at(i + 1).x - at(i).x, at(i + 1).y - at(i).y));
  }
  // 用累计弧长换算进度。时间跳转、倍速、读档与逐帧推进得到同一舰位。
  function locate(elapsedMs: number) {
    const d = elapsedMs % patrolPeriod / patrolPeriod * lengths[samples];
    let lo = 0, hi = samples;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid] <= d) lo = mid;
      else hi = mid;
    }
    const a = at(lo), b = at(hi), f = (d - lengths[lo]) / (lengths[hi] - lengths[lo]);
    const position = { x: mix(a.x, b.x, f), y: mix(a.y, b.y, f) };
    const dx = mix(b.x - at(lo - 1).x, at(hi + 1).x - a.x, f);
    const dy = mix(b.y - at(lo - 1).y, at(hi + 1).y - a.y, f);
    return { position, heading: Math.atan2(dx, -dy) };
  }
  return { points, locate };
}

export function patrolFor(seed: string, layout: CoastLayout, version: CoastVersion = currentCoastVersion) {
  const key = version + ":" + layout + ":" + seed;
  const saved = cache.get(key);
  if (saved) return saved;
  const patrol = buildPatrol(seed, layout, version);
  if (cache.size >= 8) cache.delete(cache.keys().next().value!);
  cache.set(key, patrol);
  return patrol;
}
