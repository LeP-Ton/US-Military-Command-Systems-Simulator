import type { Vector2 } from "../domain/types";

export function traceRoute(
  path: Pick<CanvasPath, "moveTo" | "lineTo">,
  waypoints: readonly { position: Vector2 }[],
) {
  if (!waypoints.length) return;
  let from = waypoints[0].position;
  path.moveTo(from.x, from.y);
  const drawn = new Set<string>();
  for (let i = 1; i < waypoints.length; i++) {
    const to = waypoints[i].position;
    // 原路返航时反向描边会填满虚线间隙。跳过重复航段，但仍把画笔移到下一段的起点。
    const forward = from.x < to.x || (from.x === to.x && from.y <= to.y);
    const [a, b] = forward ? [from, to] : [to, from];
    const key = `${a.x},${a.y}:${b.x},${b.y}`;
    if (drawn.has(key)) path.moveTo(to.x, to.y);
    else {
      path.lineTo(to.x, to.y);
      drawn.add(key);
    }
    from = to;
  }
}
