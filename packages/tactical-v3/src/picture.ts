import type { RadarHit, SatelliteLayer, TacticalPicture, Vector2 } from "@usaf/tactical-v2/edition";
import { carrierGold, onDeck } from "../../tactical/src/ui/carrierSymbol";
import { drawF35 } from "../../tactical/src/ui/F35Silhouette";
import { circle, corners, coverage, ink, radarColor, radarSymbol, recoveryZone, targetSymbol, waypoint } from "./symbols";
import { drawFlightPath } from "./route";
import { createLabels } from "./labels";

type Plane = { id?: string; state: TacticalPicture["aircraft"]; selected: boolean };

// 仅在浏览器首次绘制时创建路径，飞行刷新期间复用。
let outline: Path2D | undefined;
let canopy: Path2D | undefined;

function aircraftSymbol(ctx: CanvasRenderingContext2D, plane: Plane, view: TacticalPicture, point: Vector2) {
  const { selected, state } = plane;
  const { overlay, threat } = view;
  const color = selected ? ink.selected : ink.own;
  ctx.save();
  ctx.translate(point.x, point.y);
  if (selected) {
    ctx.strokeStyle = threat === "MISSILE_INBOUND" || threat === "LOCKED" ? ink.alarm
      : threat === "TRACKED" ? ink.amber : ink.own;
    ctx.lineWidth = 1.4;
    corners(ctx, 0, 0, 16, 16, 5);
  }
  if (overlay) {
    ctx.scale(.55, .55);
    ctx.translate(-state.position.x, -state.position.y);
    drawF35(ctx, overlay.aircraftLabel, state, color);
  } else {
    // 俯视折线保留楔形机翼与双尾特征，尺寸独立于视口比例。
    ctx.rotate(state.headingDegrees * Math.PI / 180);
    outline ??= new Path2D("M0 -15 L4 -4 L12 7 L11 10 L5 7 L7 13 L2 9 L0 11 L-2 9 L-7 13 L-5 7 L-11 10 L-12 7 L-4 -4 Z");
    ctx.lineWidth = 2;
    ctx.strokeStyle = ink.base;
    ctx.stroke(outline);
    ctx.fillStyle = color;
    ctx.fill(outline);
    ctx.fillStyle = "#1d524f";
    ctx.fill(canopy ??= new Path2D("M0 -8 L2 -3 L0 -2 L-2 -3 Z"));
  }
  ctx.restore();
}

export const drawPicture: SatelliteLayer["draw"] = (ctx, view) => {
  const { scale, radars, selection, objectives, recovery, overlay, copy, route, obstacles } = view;
  const screen = (p: Vector2) => ({ x: p.x * scale, y: p.y * scale });
  const reserve = ({ x, y }: Vector2, radius: number) => {
    const box = { x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius };
    obstacles.push(box);
    return box;
  };
  const selected = selection?.kind === "RADAR" ? selection.id : undefined;
  const planes: Plane[] = overlay ? overlay.aircraft
    .filter(a => a.active || a.id === overlay.selectedAircraftId)
    .filter(a => overlay.carrierHeading === undefined || !onDeck(a.state.position, recovery))
    .map(a => ({ ...a, selected: a.id === overlay.selectedAircraftId }))
    .sort((a, b) => Number(a.selected) - Number(b.selected))
    : [{ state: view.aircraft, selected: true }];
  const points = route.waypoints.flatMap((wp, index) => {
    if (wp.kind === "RECOVERY" && overlay) return [];
    const point = screen(wp.position);
    const coincident = objectives.some(t => Math.hypot(t.position.x - wp.position.x, t.position.y - wp.position.y) * scale < 10);
    return [{ point, index, coincident, completed: wp.status === "COMPLETED" }];
  });
  const labels = createLabels(ctx, view);
  const hits: RadarHit[] = [];
  ctx.save();
  ctx.scale(1 / scale, 1 / scale);
  ctx.lineJoin = "round";
  // 先登记所有可见符号，再排标签和方向箭头，视图中没有的雷达不会占位。
  for (const site of radars) {
    hits.push({ ...reserve(screen(site.position), 11), id: site.id });
    coverage(ctx, site, scale, site.id === selected);
  }
  for (const t of objectives) {
    const p = screen(t.position);
    reserve(p, 11);
    ctx.save();
    circle(ctx, p.x, p.y, t.attackRadius * scale);
    ctx.fillStyle = t.destroyed ? "#85928e0a" : "#ff745a14";
    ctx.fill();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.35;
    ctx.strokeStyle = t.destroyed ? "#97aaa599" : "#ff9178dc";
    ctx.stroke();
    ctx.restore();
  }
  const ship = overlay?.carrierHeading !== undefined;
  const deck = screen({ x: recovery.x + recovery.width / 2, y: recovery.y + recovery.height / 2 });
  if (ship) reserve(deck, 24);
  for (const a of planes) reserve(screen(a.state.position), 16);
  for (const p of points) reserve(p.point, p.coincident ? 15 : p.index === view.selectedIndex ? 13 : 7);
  for (const t of objectives) {
    labels.add({ text: t.label, point: screen(t.position), gap: 18, color: t.destroyed ? ink.muted : "#ff9e86" });
  }
  for (const plane of planes) {
    if (plane.id) labels.add({ text: plane.id, point: screen(plane.state.position), gap: 20, color: plane.selected ? ink.selected : ink.own });
  }
  for (const p of points) {
    if (!p.index) continue;
    labels.add({ point: p.point, text: String(p.index).padStart(2, "0"), gap: p.coincident ? 19 : p.index === view.selectedIndex ? 17 : 10,
      color: p.completed ? ink.muted : p.index === view.selectedIndex ? ink.selected : ink.own });
  }
  const selectedOnDeck = ship && !planes.some(p => p.selected);
  labels.add({ text: selectedOnDeck ? overlay.baseLabel + " · " + overlay.selectedAircraftId
    : overlay?.baseLabel ?? copy.canvas.extraction, color: ship ? carrierGold : ink.home,
    point: ship ? deck : screen({ x: recovery.x + recovery.width / 2, y: recovery.y }), gap: ship ? 27 : 4 });
  for (const site of radars) {
    const open = site.id === selected;
    const id = site.id + (site.confirmed ? "" : " ?");
    const detail = open ? [site.assessment + (site.radius ? "  ±" + Math.round(site.radius) + " u" : ""),
      site.range ? copy.mapElements.range + (site.confirmed ? "  " : "  ≈") + Math.round(site.range) + " u" : ""].filter(Boolean) : undefined;
    const box = labels.add({ text: open ? id + "  " + copy.enums.radarType[site.type] : id,
      point: screen(site.position), gap: open ? 21 : 14, color: radarColor(site), detail });
    if (box) hits.push({ ...box, id: site.id });
  }
  if (!ship) recoveryZone(ctx, view);
  ctx.restore();
  view.markRoute();
  ctx.save();
  ctx.scale(1 / scale, 1 / scale);
  drawFlightPath(ctx, view);
  if (ship) recoveryZone(ctx, view);
  for (const site of radars) radarSymbol(ctx, site, scale, site.id === selected);
  for (const p of points) {
    // 起飞点在飞机离开后出现，返航点由机场符号表达。
    if (p.index || !overlay && Math.hypot(view.aircraft.position.x * scale - p.point.x, view.aircraft.position.y * scale - p.point.y) > 20) {
      waypoint(ctx, p.point, p.index === view.selectedIndex, p.completed, p.coincident);
    }
  }
  for (const t of objectives) targetSymbol(ctx, screen(t.position), t.destroyed);
  for (const plane of planes) aircraftSymbol(ctx, plane, view, screen(plane.state.position));
  labels.paint();
  ctx.restore();
  return hits;
};
