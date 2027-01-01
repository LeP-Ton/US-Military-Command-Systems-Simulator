import { drawHull } from "../../tactical/src/ui/carrierSymbol";
import type { DisplayRadar, TacticalPicture, Vector2 } from "@usaf/tactical-v2/edition";

export const ink = {
  own: "#55dfc5", selected: "#d8fff7", radar: "#e2bf77", amber: "#f2a94b",
  target: "#ff7c62", alarm: "#ff455a", home: "#65d4a1", muted: "#92b2c8", base: "#061411",
};
type Ctx = CanvasRenderingContext2D;

export function circle(ctx: Ctx, x: number, y: number, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * Math.PI);
}

export function corners(ctx: Ctx, x: number, y: number, w: number, h: number, arm: number) {
  ctx.beginPath();
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    const a = x + i * w, b = y + j * h;
    ctx.moveTo(a - i * arm, b);
    ctx.lineTo(a, b);
    ctx.lineTo(a, b - j * arm);
  }
  ctx.stroke();
}

export function radarColor(site: DisplayRadar) {
  if (!site.confirmed) return ink.radar;
  return { EARLY_WARNING: ink.radar, ACQUISITION: ink.amber, FIRE_CONTROL: ink.target }[site.type];
}

export function coverage(ctx: Ctx, site: DisplayRadar, scale: number, selected: boolean) {
  const x = site.position.x * scale, y = site.position.y * scale;
  ctx.save();
  ctx.translate(x, y);
  const color = radarColor(site);
  if (site.range) {
    const r = site.range * scale;
    circle(ctx, 0, 0, r);
    ctx.setLineDash(site.confirmed ? [] : [6, 5]);
    if (selected) { ctx.fillStyle = color + "0c"; ctx.fill(); }
    ctx.strokeStyle = color + (selected ? "ed" : "86");
    ctx.lineWidth = selected ? 1.6 : 1;
    ctx.stroke();
    // 仅全景或完整情报输入含有实时波束方向。
    if (site.sweep !== undefined) {
      const a = (site.sweep - 90) * Math.PI / 180;
      ctx.setLineDash([]);
      ctx.rotate(a);
      const gradient = ctx.createLinearGradient(0, -r * .22, 0, 0);
      gradient.addColorStop(0, color + "00");
      gradient.addColorStop(1, color + "30");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, -.22, 0);
      ctx.fill();
      ctx.strokeStyle = color + "c9";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(r, 0);
      ctx.stroke();
    }
  }
  if (site.radius > 0) {
    circle(ctx, 0, 0, site.radius * scale);
    ctx.fillStyle = color + "0b";
    ctx.fill();
    ctx.setLineDash([1.5, 3]);
    ctx.strokeStyle = color + "ca";
    ctx.lineWidth = 1.35;
    ctx.stroke();
  }
  ctx.restore();
}

// 天线为公共基座，双弧、扇扫和准星分别表示预警、搜索和火控。
export function radarSymbol(ctx: Ctx, site: DisplayRadar, scale: number, selected: boolean) {
  ctx.save();
  ctx.translate(site.position.x * scale, site.position.y * scale);
  const color = radarColor(site);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  circle(ctx, 0, 0, 10);
  ctx.fillStyle = "#071311ee";
  ctx.fill();
  if (!site.confirmed) ctx.setLineDash([3.4, 2.2]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (site.type === "FIRE_CONTROL") {
    circle(ctx, 0, 0, 4.4);
    ctx.stroke();
    ctx.stroke(new Path2D("M0 -7 V-2 M0 2 V7 M-7 0 H-2 M2 0 H7"));
  } else {
    ctx.stroke(new Path2D("M-4 6 H4 M-2 5 L0 0 L2 5"));
    if (site.type === "EARLY_WARNING") {
      ctx.stroke(new Path2D("M-6 -3 Q0 -10 6 -3 M-3.5 -1 Q0 -5 3.5 -1"));
    } else {
      ctx.stroke(new Path2D("M-5 -4 Q-1 3 5 -2 M0 -1 L5 -6 M3 -6 Q6 -6 6 -3"));
    }
  }
  if (selected) {
    ctx.strokeStyle = "#ffda92";
    ctx.lineWidth = 2;
    corners(ctx, 0, 0, 14, 14, 5);
  }
  ctx.restore();
}

export function targetSymbol(ctx: Ctx, point: Vector2, destroyed: boolean) {
  const { x, y } = point;
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = destroyed ? "#b1bcb9" : ink.target;
  ctx.lineWidth = 2;
  ctx.shadowColor = "#020807";
  ctx.shadowBlur = 3;
  corners(ctx, 0, 0, 9, 9, 5);
  if (destroyed) ctx.stroke(new Path2D("M-5 -5 L5 5 M-5 5 L5 -5"));
  else {
    circle(ctx, 0, 0, 4);
    ctx.fillStyle = ink.base;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffb098";
    ctx.fillRect(-1, -1, 2, 2);
  }
  ctx.restore();
}

export function recoveryZone(ctx: Ctx, view: TacticalPicture) {
  const { scale, recovery: area, overlay } = view;
  const w = area.width * scale / 2, h = area.height * scale / 2;
  const x = area.x * scale + w, y = area.y * scale + h;
  ctx.save();
  ctx.translate(x, y);
  if (overlay?.carrierHeading !== undefined) {
    drawHull(ctx, overlay.carrierHeading);
    ctx.restore();
    return;
  }
  ctx.fillStyle = "#65c99a1c";
  ctx.fillRect(-w, -h, 2 * w, 2 * h);
  ctx.strokeStyle = "#78daa899";
  ctx.setLineDash([3, 4]);
  ctx.strokeRect(-w, -h, 2 * w, 2 * h);
  ctx.setLineDash([]);
  ctx.strokeStyle = ink.home;
  ctx.lineWidth = 2;
  corners(ctx, 0, 0, w, h, Math.min(10, w * .4));
  if (overlay) {
    // 跑道靠左，避免与停放在基地中心的飞机重叠。
    ctx.translate(-w - 8, 0);
    ctx.fillStyle = ink.base;
    ctx.fillRect(-4, -12, 8, 24);
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-4, -12, 8, 24);
    ctx.stroke(new Path2D("M-3 -9 H3 M-3 9 H3 M0 -6 V-3 M0 -1 V1 M0 3 V6"));
  } else {
    ctx.rotate(Math.atan2(y - view.side / 2, x - view.side / 2));
    ctx.translate(w * .82, 0);
    ctx.stroke(new Path2D("M-7 -6 L-1 0 L-7 6 M0 -6 L6 0 L0 6"));
  }
  ctx.restore();
}

export function waypoint(ctx: Ctx, point: Vector2, selected: boolean, completed: boolean, onTarget: boolean) {
  ctx.save();
  ctx.translate(point.x, point.y);
  const radius = onTarget ? 14 : selected ? 7 : 5;
  circle(ctx, 0, 0, radius);
  ctx.strokeStyle = ink.base;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = selected ? ink.selected : completed ? ink.muted : ink.own;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  if (!onTarget) {
    ctx.fillStyle = "#061411cc";
    ctx.fill();
    circle(ctx, 0, 0, 1.8);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
  }
  if (selected) {
    ctx.lineWidth = 1.2;
    circle(ctx, 0, 0, radius + 3);
    ctx.stroke();
    corners(ctx, 0, 0, radius + 6, radius + 6, 4);
  }
  ctx.restore();
}
