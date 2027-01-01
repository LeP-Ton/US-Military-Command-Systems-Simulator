import { gameConfig } from "../config/gameConfig";
import { SeededRandom } from "../core/SeededRandom";
import { distanceBetween } from "./missionRules";
import { createRadarOperatorState } from "./radarOperatorAI";
import { insertionPoint } from "./route";
import type { MissionTarget, RadarState, Vector2 } from "./types";

const rules = gameConfig.radar.deployment;
export const TARGET_FIRE_CONTROL_MARGIN = rules.coverageMargin;
type Target = Pick<MissionTarget, "id" | "position" | "attackRadius">;
interface MapSize { width: number; height: number }

function covers(radar: RadarState, target: Target) {
  return distanceBetween(radar.position, target.position) + target.attackRadius + rules.coverageMargin <= radar.range;
}

function inside(point: Vector2, world: MapSize, inset: number) {
  return point.x >= world.width * inset && point.x <= world.width * (1 - inset)
    && point.y >= world.height * inset && point.y <= world.height * (1 - inset);
}

// 从目标向外采样。火控半径取战役修正后的实际值，其他雷达按探测距离分层。
// 补试背离基地的极限位置，处理目标紧邻前进基地、合法方位很窄的情况。
function* candidates(random: SeededRandom, radar: RadarState, anchor: Target, targets: readonly Target[],
  bases: readonly Vector2[], world: MapSize) {
  const fire = radar.type === "FIRE_CONTROL";
  const limit = fire ? radar.range - anchor.attackRadius - rules.coverageMargin - 1e-6
    : Math.min(radar.range * 0.95, Math.min(world.width, world.height) * 0.36);
  const near = Math.min(limit, Math.max(rules.targetClearance, limit * (fire ? 0.55 : 0.65)));
  const center = anchor.position;
  const polar = (angle: number, radius: number) => ({
    x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle),
  });
  if (fire) {
    for (const other of targets) {
      if (other !== anchor && distanceBetween(center, other.position) <= 2 * limit) {
        yield { x: (center.x + other.position.x) / 2, y: (center.y + other.position.y) / 2 };
      }
    }
  }
  const start = random.range(0, Math.PI * 2);
  for (let i = 0; i < 72; i++) {
    // 用黄金角遍历各方向，避免随机候选恰好全部落在地图同一侧。
    yield polar(start + i * Math.PI * (3 - Math.sqrt(5)), i % 4 === 0 ? limit : random.range(near, limit));
  }
  if (fire) {
    for (const base of bases) {
      yield polar(Math.atan2(center.y - base.y, center.x - base.x), limit);
    }
  }
}

/** 只部署新战场。每次取真实目标和基地坐标，存档恢复、换机、目标被摧毁均不移动雷达。 */
export function deployTargetRadars(seed: string, radars: RadarState[], targets: readonly Target[],
  bases: readonly Vector2[] = [insertionPoint], world: MapSize = gameConfig.world,
  acceptsRadar?: (point: Vector2) => boolean): RadarState[] {
  if (!targets.length || !radars.length) return radars;
  // 先放置的站点可能占据后续唯一合法位置，重试整个布局，保持约束和种子复现性。
  for (let attempt = 0; attempt < 8; attempt++) {
    const layout = tryLayout(attempt ? seed + ":RETRY:" + attempt : seed, radars, targets, bases, world, acceptsRadar);
    if (layout) return layout;
  }
  throw new Error("地图无法容纳满足目标覆盖、基地距离与站间距的雷达布局");
}

function tryLayout(seed: string, radars: RadarState[], targets: readonly Target[], bases: readonly Vector2[], world: MapSize,
  acceptsRadar?: (point: Vector2) => boolean) {
  const fireControls = radars.filter((item) => item.type === "FIRE_CONTROL");
  const others = radars.filter((item) => item.type !== "FIRE_CONTROL");
  const deployed: RadarState[] = [];
  const extra: RadarState[] = [];
  const uncovered = () => targets.filter((target) => !deployed.some((item) =>
    item.type === "FIRE_CONTROL" && covers(item, target)));

  function place(radar: RadarState, anchor: Target, pending: readonly Target[]) {
    const fire = radar.type === "FIRE_CONTROL";
    const random = new SeededRandom(seed + ":DEPLOY:" + radar.id);
    let best: RadarState | undefined;
    let bestScore = -1;
    for (const position of candidates(random, radar, anchor, targets, bases, world)) {
      if (acceptsRadar && !acceptsRadar(position)) continue;
      if (!inside(position, world, 0) || targets.some((t) => distanceBetween(position, t.position) < rules.targetClearance)) continue;
      if (fire && bases.some((base) => distanceBetween(position, base) <= radar.range)) continue;
      if (deployed.some((other) => distanceBetween(position, other.position) <
        (fire && other.type === "FIRE_CONTROL" ? rules.fireControlSpacing : rules.spacing))) continue;
      const candidate = { ...radar, position };
      if (fire && !covers(candidate, anchor)) continue;
      const covered = pending.filter((target) => covers(candidate, target)).length;
      // 每多保护一个目标优先于内圈偏好。保留第一个同分候选，避免额外消耗随机数。
      const score = covered * 2 + Number(inside(position, world, rules.edgeRatio));
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
        if (score === pending.length * 2 + 1) break;
      }
    }
    if (best) deployed.push(best);
    return Boolean(best);
  }

  // 先保留火控位置。一个站能完整覆盖多个攻击圈时，共用该站。
  for (const radar of fireControls) {
    const pending = uncovered();
    const anchors = pending.length ? pending : targets;
    if (!anchors.some((anchor) => place(radar, anchor, pending))) return;
  }
  for (const target of targets) {
    const pending = uncovered();
    if (!pending.includes(target)) continue;
    const id = "FC-" + target.id;
    const guard = {
      ...fireControls[0], id, operator: createRadarOperatorState(),
      sweepAngleDegrees: new SeededRandom(seed + ":SWEEP:" + id).range(0, 360),
    };
    if (!place(guard, target, pending)) return;
    extra.push(guard);
  }

  // 搜索与预警雷达轮流围绕各目标取点，避免所有站点都围绕第一处目标。
  for (const [index, radar] of others.entries()) {
    const placed = targets.some((_, offset) => place(radar, targets[(index + offset) % targets.length], []));
    if (!placed) return;
  }
  // 保持基础雷达的顺序，避免改变情报和模拟的处理次序。
  const byId = new Map(deployed.map((radar) => [radar.id, radar]));
  return [...radars, ...extra].map((item) => byId.get(item.id)!);
}
