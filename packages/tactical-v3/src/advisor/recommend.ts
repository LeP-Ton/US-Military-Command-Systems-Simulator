import { occupied, proposalId } from "../../../tactical-v2/src/game/advisorLeg";
import { gameConfig } from "../../../tactical/src/config/gameConfig";
import { distanceBetween as distance, isInsideExtraction } from "../../../tactical/src/domain/missionRules";
import { getRemainingRouteDistance } from "../../../tactical/src/domain/route";
import type { ExtractionArea, MissionSession, ThreatStage, Vector2 } from "../../../tactical/src/domain/types";
import { estimateShadow, visibleSites } from "../../../tactical-v2/src/domain/shadow";
import { missionTerrain, type TerrainVersion } from "../../../tactical-v2/src/domain/terrain";
import { mosaicSpeedFactor } from "../../../tactical-v2/src/domain/weatherMosaic";

export type Advice = { kind: "quiet" | "locked" | "keep" | "fuel" } | {
  kind: "insert";
  after: number;
  from: Vector2;
  point: Vector2;
  to: Vector2;
  extra: number;
  reason: "shadow" | "coverage" | "weather";
};

// 限定为游戏地图公开信息。告警没有方向，不能据此推断隐藏站点的位置。
export type Situation = Pick<MissionSession, "seed" | "elapsedMs" | "route" | "weather" |
  "radarIntel" | "target" | "extractionArea"> & {
  terrainVersion?: TerrainVersion;
  aircraft: Pick<MissionSession["aircraft"], "position" | "fuelRemaining">;
};

function nearSegment(a: Vector2, b: Vector2, p: Vector2) {
  const x = b.x - a.x, y = b.y - a.y;
  if (!x && !y) return distance(a, p);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y)));
  return distance(p, { x: a.x + t * x, y: a.y + t * y });
}

// 撤离按第一次进入矩形区结算。计算线段进入的位置，区内部分不再产生收益或代价。
export function entryPoint(a: Vector2, b: Vector2, area: ExtractionArea): Vector2 | undefined {
  let start = 0, end = 1;
  for (const axis of ["x", "y"] as const) {
    const low = area[axis], high = low + (axis === "x" ? area.width : area.height);
    const delta = b[axis] - a[axis];
    if (delta === 0) {
      if (a[axis] < low || a[axis] > high) return undefined;
      continue;
    }
    const first = (low - a[axis]) / delta, last = (high - a[axis]) / delta;
    start = Math.max(start, Math.min(first, last));
    end = Math.min(end, Math.max(first, last));
    if (start > end) return undefined;
  }
  return { x: a.x + (b.x - a.x) * start, y: a.y + (b.y - a.y) * start };
}

function reader(field: Situation, stage: ThreatStage) {
  const surface = missionTerrain(field, "F-117");
  const sites = visibleSites({ radarIntel: field.radarIntel, radars: [] }, false)
    .filter(site => site.range).map(site => ({ site, shadow: estimateShadow(surface, site) }));

  // 只用已报告的覆盖估计，同一轮研判复用地表和遮蔽计算。
  return function measure(nodes: Vector2[]) {
    const crossed = new Set<string>();
    let exposure = 0, masked = 0, delay = 0, total = 0;
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i], d = distance(a, b);
      const count = Math.max(1, Math.ceil(d / 16)), step = d / count;
      total += d;
      for (let j = 0; j < count; j++) {
        const t = (j + .5) / count;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const speed = mosaicSpeedFactor(p, field.weather, surface, field.elapsedMs);
        delay += step * (1 / speed - 1);
        for (const { site, shadow } of sites) {
          const r = distance(p, site.position) / site.range!;
          if (r >= 1) continue;
          crossed.add(site.id);
          const weight = step * (1 - r * r);
          exposure += weight;
          if (shadow(p) === "masked") masked += weight;
        }
      }
    }
    const caution = stage === "LOCKED" || stage === "MISSILE_INBOUND" ? 1.25 : 1;
    return { sites: crossed.size, total, exposure, masked, delay, cost: total * .4 + (exposure - masked * .5) * caution + delay * .5 };
  };
}

function compareLeg(field: Situation, active: number, withdrawing: boolean, measure: ReturnType<typeof reader>, previous?: Vector2): Advice {
  const { route, aircraft, target, extractionArea } = field;
  const from = route.waypoints[active]?.position;
  const next = route.waypoints[active + 1];
  if (!from || next?.kind !== "NAVIGATION") return { kind: "locked" };
  const to = next.position;
  const length = distance(from, to);
  // 有时玩家只让航段穿过目标或撤离区，并未单独设点。不能让绕行破坏这类计划。
  if (length < 80 || isInsideExtraction(from, extractionArea)) return { kind: "keep" };
  if (!target.destroyed && distance(to, target.position) > target.attackRadius &&
      distance(from, target.position) > target.attackRadius &&
      nearSegment(from, to, target.position) <= target.attackRadius) return { kind: "keep" };
  const center = { x: extractionArea.x + extractionArea.width / 2, y: extractionArea.y + extractionArea.height / 2 };
  if (!isInsideExtraction(to, extractionArea) &&
      nearSegment(from, to, center) <= Math.hypot(extractionArea.width, extractionArea.height) / 2) return { kind: "keep" };

  if (target.destroyed && active === route.activeWaypointIndex && entryPoint(aircraft.position, from, extractionArea)) return { kind: "keep" };

  const budget = aircraft.fuelRemaining - getRemainingRouteDistance(route, aircraft.position) - 10;
  if (budget <= 0) return { kind: "fuel" };
  const exit = withdrawing ? entryPoint(from, to, extractionArea) : undefined;
  const original = measure([from, exit ?? to]);
  const margin = Math.max(6, original.total * .025);
  let best = original.cost - margin;
  let result: Advice = { kind: "keep" };
  for (const side of [-1, 1]) {
    for (const offset of [.12, .24, .36]) {
      const k = side * Math.min(offset, 140 / length);
      const point = {
        x: Math.round((from.x + to.x) / 2 + k * (to.y - from.y)),
        y: Math.round((from.y + to.y) / 2 - k * (to.x - from.x)),
      };
      if (point.x < 0 || point.y < 0 || point.x > gameConfig.world.width || point.y > gameConfig.world.height) continue;
      const extra = distance(from, point) + distance(point, to) - length;
      if (extra > budget) continue;
      // 不建议尚未抵达新增点就会结束的航段，也不能破坏原有的撤离路径。
      if (withdrawing && entryPoint(from, point, extractionArea)) continue;
      const end = withdrawing ? entryPoint(point, to, extractionArea) : undefined;
      if (exit && !end) continue;
      const option = measure([from, point, end ?? to]);
      // 撤离时单独比较含当前天气减速的航段用时，不为小幅评分变化增加长绕行。
      if (withdrawing && option.total + option.delay > (original.total + original.delay) * 1.05) continue;
      if (option.cost >= original.cost - margin) continue;
      // 仅在旧候选仍通过全部检查时保持它，明显更优的候选可以替代。
      const score = option.cost - (point.x === previous?.x && point.y === previous.y ? margin : 0);
      if (score >= best) continue;
      const cover = (option.masked - original.masked) * .5;
      const weather = (original.delay - option.delay) * .5;
      const reason = cover > Math.max(weather, original.exposure - option.exposure) ? "shadow"
        : weather > original.exposure - option.exposure ? "weather" : "coverage";
      result = { kind: "insert", after: active, from, to, point, extra, reason };
      best = score;
    }
  }
  return result;
}

export type Risk = "unknown" | "low" | "medium" | "high";
export interface Leg {
  index: number;
  risk: Risk;
  sites: number;
  cover: boolean;
  slow: boolean;
  withdrawal: boolean;
}

export interface Review {
  legs: Leg[];
  focus?: Leg;
  issue?: "range" | "target" | "exit";
  candidate: Advice;
}

// 求进入目标圆的第一个位置。只有从这里开始才承认进入撤离区，避免把先经过的撤离区算作完成。
function strikePoint(a: Vector2, b: Vector2, center: Vector2, radius: number) {
  const x = b.x - a.x, y = b.y - a.y, d = x * x + y * y;
  const dx = a.x - center.x, dy = a.y - center.y;
  const c = dx * dx + dy * dy - radius * radius;
  if (c <= 0) return a;
  const dot = dx * x + dy * y, disc = dot * dot - d * c;
  if (!d || disc < 0) return;
  const t = (-dot - Math.sqrt(disc)) / d;
  if (t >= 0 && t <= 1) return { x: a.x + t * x, y: a.y + t * y };
}

export function reviewRoute(field: Situation, stage: ThreatStage, planning: boolean, previous?: Vector2, rejected?: ReadonlySet<string>): Review {
  const { aircraft, route, target, extractionArea } = field;
  const legs: Leg[] = [];
  const active = route.activeWaypointIndex;
  if (!route.waypoints[active]) return { legs, candidate: { kind: "quiet" } };
  const measure = reader(field, stage);
  const known = field.radarIntel.some(r => r.estimatedPosition && r.estimatedRange);
  let from = aircraft.position, hit = target.destroyed, exit = false, length = 0;
  for (let i = active; i < route.waypoints.length; i++) {
    const to = route.waypoints[i].position;
    const strike = hit ? from : strikePoint(from, to, target.position, target.attackRadius);
    const end = strike && entryPoint(strike, to, extractionArea);
    const m = measure([from, end ?? to]);
    // 分级仅表达航段与已知覆盖的重合程度，不暗示真实发现概率。
    const density = (m.exposure - m.masked * .5) / Math.max(m.total, 1);
    const risk = !known ? "unknown" : density >= .35 ? "high" : m.exposure > 0 ? "medium" : "low";
    legs.push({ index: i, risk, sites: m.sites, cover: m.masked > 0, slow: m.delay > 0, withdrawal: hit });
    length += m.total;
    if (strike) hit = true;
    if (end) { exit = true; break; }
    from = to;
  }
  const issue = length > aircraft.fuelRemaining ? "range" : !hit ? "target" : !exit ? "exit" : undefined;
  const focus = legs.find(l => l.risk === "high") ?? legs.find(l => l.sites || l.slow) ?? legs[0];
  const editable = legs.filter(l => planning || l.index > active);
  let candidate: Advice = { kind: editable.length ? "keep" : "locked" };
  if (issue === "range") candidate = { kind: "fuel" };
  else for (const l of editable) {
    if ((!l.sites && !l.slow) || occupied(route, l.index - 1)) continue;
    const plan = compareLeg(field, l.index - 1, l.withdrawal, measure, previous);
    if (plan.kind === "insert" && rejected?.has(proposalId(route, plan.after, plan.point))) continue;
    if (plan.kind === "insert" || plan.kind === "fuel") { candidate = plan; break; }
  }
  return { legs, focus, issue, candidate };
}
