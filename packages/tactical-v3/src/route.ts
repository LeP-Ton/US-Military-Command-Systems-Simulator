import type { RouteObstacle, RouteSegment, TacticalPicture } from "@usaf/tactical-v2/edition";
import { ink } from "./symbols";

type Leg = RouteSegment["primary"];
const color = (leg: Leg) => leg.state === "completed" ? ink.muted : leg.recovery
  ? ink.amber : leg.state === "active" ? ink.selected : ink.own;

// 每约 160 个屏幕像素放一枚小箭头。往返共线时仍保留两个方向。
export function chevrons(leg: Leg, scale: number, flown: number, offset: number,
  obstacles: RouteObstacle[], time?: number) {
  const dx = (leg.to.x - leg.from.x) * scale, dy = (leg.to.y - leg.from.y) * scale;
  const length = Math.hypot(dx, dy);
  if (leg.state === "completed" || length - flown < 36) return [];
  const ux = dx / length, uy = dy / length;
  const count = Math.max(1, Math.round(length / 160));
  const step = length / count;
  const moving = leg.state === "active" && time !== undefined;
  const phase = moving ? time * .024 % step : 0;
  const points = [];
  for (let i = 0; i < count; i++) {
    for (const shift of moving ? [0] : [0, -17, 17, -32, 32]) {
      const d = i * step + ((step / 2 + phase) % step) + shift;
      if (d < flown + 16 || d > length - 16) continue;
      const x = leg.from.x * scale + ux * d + offset * uy;
      const y = leg.from.y * scale + uy * d - offset * ux;
      if (obstacles.some(b => x > b.x - 6 && x < b.x + b.width + 6 && y > b.y - 6 && y < b.y + b.height + 6)) continue;
      points.push({ x, y, angle: Math.atan2(dy, dx) });
      break;
    }
  }
  return points;
}

export function drawFlightPath(ctx: CanvasRenderingContext2D, view: TacticalPicture) {
  const { segments, scale, aircraft, obstacles, timestamp } = view;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = "round";
  for (const { primary, opposite } of segments) {
    const { from, to, state, recovery } = primary;
    const dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const position = aircraft.position;
    const progress = state === "active" ? Math.max(0, Math.min(1,
      ((position.x - from.x) * dx + (position.y - from.y) * dy) / (length * length))) : 0;
    function stroke(a: number, b: number, done: boolean) {
      if (b <= a) return;
      ctx.beginPath();
      ctx.moveTo((from.x + dx * a) * scale, (from.y + dy * a) * scale);
      ctx.lineTo((from.x + dx * b) * scale, (from.y + dy * b) * scale);
      ctx.setLineDash(recovery && !done ? [7, 6] : []);
      const width = done ? 1.2 : state === "active" ? 2.2 : 1.55;
      ctx.strokeStyle = "#02100ed6";
      ctx.lineWidth = width + 2;
      ctx.stroke();
      ctx.strokeStyle = done ? "#8caaaa99" : color(primary);
      ctx.lineWidth = width;
      ctx.stroke();
    }
    stroke(0, progress, true);
    stroke(progress, 1, state === "completed");
    ctx.setLineDash([]);
    for (const leg of opposite ? [primary, opposite] : [primary]) {
      const flown = leg === primary ? progress * length * scale : 0;
      for (const arrow of chevrons(leg, scale, flown, opposite ? 6 : 0, obstacles, timestamp)) {
        ctx.save();
        obstacles.push({ x: arrow.x - 5, y: arrow.y - 5, width: 10, height: 10 });
        ctx.translate(arrow.x, arrow.y);
        ctx.rotate(arrow.angle);
        ctx.beginPath();
        ctx.moveTo(-3, -4);
        ctx.lineTo(3, 0);
        ctx.lineTo(-3, 4);
        ctx.lineWidth = 4;
        ctx.strokeStyle = ink.base;
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.strokeStyle = color(leg);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  ctx.restore();
}
