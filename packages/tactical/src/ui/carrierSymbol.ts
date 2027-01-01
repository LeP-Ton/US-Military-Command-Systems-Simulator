import type { ExtractionArea, Vector2 } from "../domain/types";
import type { RouteObstacle } from "./routePath";
import type { MapOverlay } from "./mapOverlay";

export function onDeck(position: Vector2, area: ExtractionArea) {
  return Math.hypot(position.x - area.x - area.width / 2, position.y - area.y - area.height / 2) < 1e-6;
}

// 与 F-117 一样使用金色俯视剪影。舰艏朝上，轮廓同时供地图、图例和门户使用。
export const carrierGold = "#f8c44b";
export const carrierOutline = `M-2.8 -23 L2.6 -23 5 -18 5 -13 6.5 -12 6.5 -9
  8 -8 8 3 6 5 6 9 7.5 9 7.5 14 6 14 6 20 4 22 3 22 3 23
  -3.5 23 -3.5 22 -5.5 22 -5.5 18 -7 17 -7 12 -5.5 11 -5.5 3
  -7 2 -7 -3 -5.5 -4 -5.5 -15 -4.5 -16 -4.5 -20 Z`;
// 舰岛偏右舷，左舷留出贯通的飞行甲板。
export const carrierIsland = "M3 -11 H5 V-8 H6.5 V-3 H5.5 V3 H3 V1 H2 V-6 H3 Z";
export const deckMarks = `M-2.5 -19 V18 M-4 -16 L-2.5 -19 -1 -16
  M3 9 a1.65 1.65 0 1 1 -3.3 0 a1.65 1.65 0 1 1 3.3 0
  M3 16 a1.65 1.65 0 1 1 -3.3 0 a1.65 1.65 0 1 1 3.3 0`;

function createPaths() {
  return { hull: new Path2D(carrierOutline), island: new Path2D(carrierIsland), marks: new Path2D(deckMarks) };
}

let paths: ReturnType<typeof createPaths> | undefined;

export function drawHull(ctx: CanvasRenderingContext2D, heading: number) {
  const shape = (paths ??= createPaths());
  ctx.save();
  ctx.setLineDash([]);
  ctx.rotate(heading);
  ctx.strokeStyle = "#07100e";
  ctx.lineWidth = 2;
  ctx.stroke(shape.hull);
  ctx.fillStyle = carrierGold;
  ctx.fill(shape.hull);
  ctx.fillStyle = "#513b16";
  ctx.fill(shape.island);
  ctx.strokeStyle = "#93601e";
  ctx.lineWidth = 1;
  ctx.stroke(shape.marks);
  ctx.restore();
}

interface Viewport {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  scale: number;
}

// 优先向左放置舰名。窄屏和放大后依次试用舰艇上方、下方和右侧。
export function carrierLabel(x: number, y: number, width: number, view: Viewport, obstacles: RouteObstacle[]) {
  // 经典地图在宽画布中居中，留白不属于海图。
  const side = Math.min(view.width, view.height);
  const left = (view.width - side) / 2 - view.offsetX;
  const top = (view.height - side) / 2 - view.offsetY;
  const padding = 10;
  if (x < left || x > left + side || y < top || y > top + side) return;
  const center = Math.max(left + padding, Math.min(x - width / 2, left + side - width - padding));
  const candidates = [
    { x: x - width - 26, y }, { x: center, y: y - 34 },
    { x: center, y: y + 34 }, { x: x + 26, y },
  ];
  return candidates.find(p => p.x >= left + padding && p.x + width <= left + side - padding
    && p.y - 8 >= top && p.y + 8 <= top + side
    && !obstacles.some(b => p.x < b.x + b.width && p.x + width > b.x && p.y - 8 < b.y + b.height && p.y + 8 > b.y));
}

export function drawCarrier(ctx: CanvasRenderingContext2D, overlay: MapOverlay, area: ExtractionArea,
  view: Viewport, obstacles: RouteObstacle[]) {
  if (overlay.carrierHeading === undefined) return;
  const selected = overlay.aircraft.find(a => a.id === overlay.selectedAircraftId);
  const label = selected && onDeck(selected.state.position, area)
    ? overlay.baseLabel + " · " + selected.id : overlay.baseLabel;
  const x = (area.x + area.width / 2) * view.scale, y = (area.y + area.height / 2) * view.scale;
  ctx.save();
  ctx.scale(1 / view.scale, 1 / view.scale);
  ctx.translate(x, y);
  drawHull(ctx, overlay.carrierHeading);
  ctx.font = "11px monospace";
  const point = carrierLabel(x, y, ctx.measureText(label).width, view, obstacles);
  if (point) {
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = "#07100e";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeText(label, point.x - x, point.y - y);
    ctx.fillStyle = carrierGold;
    ctx.fillText(label, point.x - x, point.y - y);
  }
  ctx.restore();
}

// 仅在航线规划时显示预定航迹，低于航点、飞机和战术符号。
export function drawPatrol(ctx: CanvasRenderingContext2D, overlay: MapOverlay | undefined, scale: number) {
  const points = overlay?.patrol;
  if (!points?.length) return;
  ctx.save();
  ctx.strokeStyle = "rgba(248,196,75,.52)";
  ctx.lineWidth = 1.15 / scale;
  ctx.setLineDash([5 / scale, 5 / scale]);
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}
