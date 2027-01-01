import { isInsideExtraction } from "../domain/missionRules";
import type { MissionSession, Vector2 } from "../domain/types";

type RouteView = Pick<MissionSession, "route" | "status" | "extractionArea">;
type LegState = "completed" | "active" | "planned";

interface Leg {
  from: Vector2;
  to: Vector2;
  state: LegState;
  recovery: boolean;
}

interface RouteArrow extends Vector2 {
  angle: number;
  opacity: number;
}

export interface RouteSegment {
  primary: Leg;
  opposite?: Leg;
}

const priority = { completed: 0, planned: 1, active: 2 };

// 在共线的中间航点处分段，确保去程有中途航点、返程直飞时也只画一条虚线。
function splitLeg(from: Vector2, to: Vector2, points: Vector2[]) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return [];
  const along = (point: Vector2) => ((point.x - from.x) * dx + (point.y - from.y) * dy) / length;
  const middle = points.filter((point) => {
    const cross = (point.x - from.x) * dy - (point.y - from.y) * dx;
    return Math.abs(cross) < 0.001 * length && along(point) > 0.001 && along(point) < length - 0.001;
  });
  return [from, ...middle.sort((a, b) => along(a) - along(b)), to];
}

export function routeSegments({ route, status, extractionArea }: RouteView, returningFrom?: Vector2): RouteSegment[] {
  const { waypoints, activeWaypointIndex } = route;
  const points = waypoints.map((point) => point.position);
  const segments = new Map<string, RouteSegment>();
  const last = waypoints.at(-1);
  const exit = last?.kind === "NAVIGATION" && isInsideExtraction(last.position, extractionArea);
  for (let i = 1; i < points.length; i++) {
    const state = status !== "PLANNING" && i < activeWaypointIndex ? "completed"
      : status === "RUNNING" && i === activeWaypointIndex ? "active" : "planned";
    const recovery = waypoints[i].kind === "RECOVERY" || (i === points.length - 1 && exit);
    // 舰位持续移动，当前返舰段从飞机位置连向甲板，不能继续投影到先前的固定航段。
    const start = returningFrom && recovery && state === "active" ? returningFrom : points[i - 1];
    const path = splitLeg(start, points[i], points);
    for (let j = 1; j < path.length; j++) {
      const from = path[j - 1];
      const to = path[j];
      if (from.x === to.x && from.y === to.y) continue;
      const forward = from.x < to.x || (from.x === to.x && from.y < to.y);
      const [a, b] = forward ? [from, to] : [to, from];
      const key = `${a.x},${a.y}:${b.x},${b.y}`;
      const leg: Leg = { from, to, state, recovery };
      const segment = segments.get(key);
      if (!segment) {
        segments.set(key, { primary: leg });
        continue;
      }
      // 共用描边优先跟随当前方向，另一方向只保留错开的箭头。
      const first = segment.primary;
      const reverse = first.from.x === to.x && first.from.y === to.y;
      if (priority[state] > priority[first.state]) {
        if (reverse) segment.opposite = first;
        segment.primary = leg;
      } else if (reverse && (!segment.opposite || priority[state] > priority[segment.opposite.state])) {
        segment.opposite = leg;
      }
    }
  }
  return [...segments.values()];
}

export interface RouteObstacle {
  x: number;
  y: number;
  width: number;
  height: number;
}

// 只在渲染层使用画布逻辑像素，间隔、箭头尺寸和流速不随战场比例、设备像素密度或模拟倍率变化。
const spacing = 80;
const pixelsPerSecond = 18;

export function routeArrows(leg: Leg, scale: number, offset: number, obstacles: RouteObstacle[],
  flown: number, timestampMs?: number) {
  const dx = (leg.to.x - leg.from.x) * scale;
  const dy = (leg.to.y - leg.from.y) * scale;
  const length = Math.hypot(dx, dy);
  const arrows: RouteArrow[] = [];
  if (length - flown < 24) return arrows;
  const ux = dx / length;
  const uy = dy / length;
  const angle = Math.atan2(dy, dx);
  const count = Math.max(1, Math.round(length / spacing));
  const step = length / count;
  const moving = leg.state === "active" && timestampMs !== undefined;
  // 短段只在中间的安全区域循环，避免唯一的箭头长时间藏在端点下。
  const travel = count === 1 ? Math.max(8, step - 48) : step;
  const periodMs = Math.max(2000, travel / pixelsPerSecond * 1000);
  const phase = moving ? ((timestampMs / periodMs + 0.5) % 1 - 0.5) * travel : 0;
  const shifts = moving ? [0] : [0, 14, -14, 26, -26];
  for (let i = 0; i < count; i++) {
    const center = (i + 0.5) * step + phase;
    // 静态箭头被编号挡住时可向两边让位，流动箭头只淡出，避免位置跳动。
    for (const shift of shifts) {
      if (count > 1 && Math.abs(shift) > step / 3) continue;
      const d = center + shift;
      const edge = Math.min(d - flown, length - d);
      if (edge < 12) continue;
      const x = leg.from.x * scale + d * ux + offset * uy;
      const y = leg.from.y * scale + d * uy - offset * ux;
      let clearance = edge;
      for (const box of obstacles) {
        const gap = Math.max(box.x - x, x - box.x - box.width, box.y - y, y - box.y - box.height);
        clearance = Math.min(clearance, gap);
        if (clearance < 7) break;
      }
      if (clearance < 7) continue;
      const fade = count === 1 ? Math.min(1, (0.5 - Math.abs(phase) / travel) * 8) : 1;
      arrows.push({ x, y, angle, opacity: moving ? Math.min(fade, (clearance - 7) / 9) : 1 });
      break;
    }
  }
  return arrows;
}

function color(leg: Leg) {
  if (leg.state === "completed") return "#52746a";
  if (leg.recovery) return leg.state === "active" ? "#ffcd65" : "#dba44c";
  return leg.state === "active" ? "#6fffe0" : "#54c9aa";
}

export function drawRoute(context: CanvasRenderingContext2D, mission: MissionSession, scale: number,
  obstacles: RouteObstacle[], timestampMs?: number, carrier = false) {
  if (scale <= 0) return;
  context.save();
  context.scale(1 / scale, 1 / scale);
  const segments = routeSegments(mission, carrier ? mission.aircraft.position : undefined);
  const aircraft = mission.aircraft.position;
  const arrows: (RouteArrow & { fill: string })[] = [];
  for (const { primary, opposite } of segments) {
    const { from, to, state } = primary;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    // 进度投影到该段，原路返回时以实际飞行方向为准。
    const progress = state === "active"
      ? Math.max(0, Math.min(1, ((aircraft.x - from.x) * dx + (aircraft.y - from.y) * dy) / (length * length)))
      : 0;
    const flown = progress * length * scale;
    const stroke = (start: number, end: number, leg: Leg) => {
      if (end <= start) return;
      context.beginPath();
      context.moveTo((from.x + dx * start) * scale, (from.y + dy * start) * scale);
      context.lineTo((from.x + dx * end) * scale, (from.y + dy * end) * scale);
      context.lineWidth = leg.state === "active" ? 3 : 2.25;
      context.strokeStyle = color(leg);
      context.globalAlpha = leg.state === "active" ? 0.95 : 0.72;
      context.setLineDash([10, 7]);
      context.lineDashOffset = start * length * scale;
      context.stroke();
    };
    if (progress > 0) stroke(0, progress, { ...primary, state: "completed" });
    stroke(progress, 1, primary);
    const addArrows = (leg: Leg, passed: number) => {
      for (const arrow of routeArrows(leg, scale, opposite ? 8 : 0, obstacles, passed, timestampMs)) {
        arrows.push({ ...arrow, fill: color(leg) });
      }
    };
    if (opposite) addArrows(opposite, 0);
    addArrows(primary, flown);
  }
  context.setLineDash([]);
  context.lineJoin = "round";
  context.strokeStyle = "#061411";
  context.lineWidth = 2.5;
  for (const arrow of arrows) {
    context.save();
    context.translate(arrow.x, arrow.y);
    context.rotate(arrow.angle);
    context.globalAlpha = arrow.opacity;
    context.fillStyle = arrow.fill;
    context.beginPath();
    context.moveTo(7, 0);
    context.lineTo(-6, -6);
    context.lineTo(-3, 0);
    context.lineTo(-6, 6);
    context.closePath();
    context.stroke();
    context.fill();
    context.restore();
  }
  context.restore();
}
