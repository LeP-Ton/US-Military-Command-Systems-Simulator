import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { Vector2 } from "../edition";

// 视口左上角取全图归一化坐标，窗口重排时中心位置与倍率不变。
export interface Camera extends Vector2 { zoom: number }
export const fullMap: Camera = { x: 0, y: 0, zoom: 1 };
const middle = { x: .5, y: .5 };

export function reframe(view: Camera, zoom: number, from = middle, to = from): Camera {
  zoom = Math.max(1, Math.min(6, zoom));
  if (zoom === 1) return fullMap;
  const axis = (key: keyof Vector2) => Math.max(0, Math.min(1 - 1 / zoom,
    view[key] + from[key] / view.zoom - to[key] / zoom));
  return { x: axis("x"), y: axis("y"), zoom };
}

// 定位和手势使用同一归一化坐标及边界。只有主动跟随时才持续居中。
export function focusPoint(view: Camera, point: Vector2, follow = false): Camera {
  const visible = (axis: keyof Vector2) => point[axis] >= view[axis] && point[axis] <= view[axis] + 1 / view.zoom;
  if (view.zoom === 1 || (!follow && visible("x") && visible("y"))) return view;
  const next = reframe(fullMap, view.zoom, point, middle);
  return next.x === view.x && next.y === view.y ? view : next;
}

type Point = { clientX: number; clientY: number };
function local(canvas: HTMLCanvasElement, p: Point) {
  const rect = canvas.getBoundingClientRect();
  return { x: (p.clientX - rect.left) / rect.width, y: (p.clientY - rect.top) / rect.height };
}
const distance = (a: Point, b: Point) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
function midpoint(a: Point, b: Point) {
  return { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 };
}

export function useMapCamera(ref: RefObject<HTMLCanvasElement>, onManualMove?: () => void) {
  const [view, setView] = useState(fullMap);
  const locate = useCallback((point: Vector2, follow = false) => {
    setView(v => focusPoint(v, point, follow));
  }, []);
  const fingers = useRef(new Map<number, Point>()).current;
  const pending = useRef<Point>();
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      onManualMove?.();
      const at = local(canvas, e);
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1);
      setView(v => reframe(v, v.zoom * Math.exp(-delta * .0025), at));
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => canvas.removeEventListener("wheel", wheel);
  }, [ref, onManualMove]);

  function down(e: PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const point = { clientX: e.clientX, clientY: e.clientY };
    fingers.set(e.pointerId, point);
    pending.current = fingers.size === 1 && e.button === 0 ? point : undefined;
  }

  function move(e: PointerEvent<HTMLCanvasElement>, draggingWaypoint: boolean) {
    const old = fingers.get(e.pointerId);
    if (!old) return false;
    if (pending.current && distance(pending.current, e) < 4) return true;
    pending.current = undefined;
    const point = { clientX: e.clientX, clientY: e.clientY };
    fingers.set(e.pointerId, point);
    const canvas = e.currentTarget;
    if (fingers.size === 1) {
      if (draggingWaypoint) return false;
      onManualMove?.();
      const from = local(canvas, old), to = local(canvas, point);
      setView(v => reframe(v, v.zoom, from, to));
    } else if (fingers.size === 2) {
      onManualMove?.();
      const other = [...fingers.values()].find(p => p !== point)!;
      const ratio = distance(point, other) / Math.max(1, distance(old, other));
      const from = local(canvas, midpoint(old, other)), to = local(canvas, midpoint(point, other));
      setView(v => reframe(v, v.zoom * ratio, from, to));
    }
    return true;
  }

  function up(e: PointerEvent<HTMLCanvasElement>) {
    const tap = !!pending.current && distance(pending.current, e) < 4;
    fingers.delete(e.pointerId);
    pending.current = undefined;
    return tap;
  }

  return { view, locate, down, move, up, multitouch: () => fingers.size > 1,
    reset: () => { onManualMove?.(); setView(fullMap); },
    step(direction: number) {
      setView(v => reframe(v, Math.round((v.zoom + direction) * 10) / 10));
    },
  };
}
