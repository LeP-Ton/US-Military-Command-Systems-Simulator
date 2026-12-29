import { ink } from "./symbols";
import type { TacticalPicture, Vector2 } from "@usaf/tactical-v2/edition";

type Box = { x: number; y: number; width: number; height: number };

// 所有避让距离使用画布逻辑像素，和航线箭头、天气标签采用同一坐标系。
export function labelBox(x: number, y: number, width: number, height: number, side: number, occupied: Box[], gap = 12) {
  let best: Box | undefined;
  let minimum = Infinity;
  for (const row of [0, -1, 1, -2, 2]) {
    for (const left of [x + gap, x - gap - width]) {
      const box = {
        x: Math.max(2, Math.min(side - width - 2, left)),
        y: Math.max(2, Math.min(side - height - 2, y - height / 2 + row * (height + 2))),
        width, height,
      };
      let overlap = 0;
      for (const b of occupied) {
        const w = Math.min(box.x + width, b.x + b.width) - Math.max(box.x, b.x) + 1;
        const h = Math.min(box.y + height, b.y + b.height) - Math.max(box.y, b.y) + 1;
        if (w > 0 && h > 0) overlap += w * h;
      }
      if (!overlap) return box;
      if (overlap < minimum) { minimum = overlap; best = box; }
    }
  }
  return best!;
}

interface Label {
  text: string;
  point: Vector2;
  color: string;
  gap?: number;
  detail?: string[];
}

// 按当前底图亮度在暗部减少衬底，亮部加强衬底。只读取预先缓存的缩略亮度。
export function createLabels(ctx: CanvasRenderingContext2D, view: TacticalPicture) {
  const { visible, obstacles } = view;
  const side = visible.width;
  const labels: (Label & { box: Box })[] = [];
  const font = 'bold 11px monospace';
  return {
    add(label: Label) {
      const { text, point, detail = [], gap } = label;
      if (point.x < visible.x || point.x > visible.x + side || point.y < visible.y || point.y > visible.y + side) return;
      ctx.save();
      ctx.font = font;
      const width = Math.min(side - 4, Math.ceil(Math.max(...[text, ...detail].map(line => ctx.measureText(line).width))) + (detail.length ? 18 : 7));
      ctx.restore();
      const height = detail.length ? 26 + detail.length * 15 : 16;
      const local = obstacles.map(b => ({ ...b, x: b.x - visible.x, y: b.y - visible.y }));
      const box = labelBox(point.x - visible.x, point.y - visible.y, width, height, side, local, gap);
      box.x += visible.x;
      box.y += visible.y;
      obstacles.push(box);
      labels.push({ ...label, box });
      return box;
    },
    paint() {
      ctx.save();
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      for (const { box, point, color, text, detail } of labels) {
        const { x, y, width, height } = box;
        const anchorX = Math.max(x, Math.min(point.x, x + width));
        const anchorY = Math.max(y, Math.min(point.y, y + height));
        const dx = anchorX - point.x, dy = anchorY - point.y;
        const d = Math.hypot(dx, dy);
        if (d > 15) {
          ctx.strokeStyle = color + "ad";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(point.x + 10 * dx / d, point.y + 10 * dy / d);
          ctx.lineTo(anchorX, anchorY);
          ctx.stroke();
        }
        ctx.fillStyle = detail ? "#061411f2" : ink.base + (view.lightAt(x + width / 2, y + height / 2) ? "d9" : "96");
        ctx.beginPath();
        ctx.roundRect(x, y, width, height, 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.font = font;
        if (detail) {
          ctx.fillRect(x, y + 2, 2, height - 4);
          ctx.fillText(text, x + 9, y + 12, width - 16);
          ctx.fillStyle = "#d3e3de";
          ctx.font = "11px monospace";
          detail.forEach((line, i) => ctx.fillText(line, x + 9, y + 29 + i * 15, width - 16));
        } else {
          ctx.shadowColor = "#000";
          ctx.shadowBlur = 2;
          ctx.fillText(text, x + 3.5, y + 8.5, width - 7);
          ctx.shadowBlur = 0;
        }
      }
      ctx.restore();
    },
  };
}
