import { useEffect, useMemo, useState } from "react";
import type { RouteState } from "../../../tactical/src/domain/types";
import type { Site } from "../domain/shadow";
import type { HeightField } from "../domain/terrain";
import type { ShadowStyle } from "../edition";
import type { Camera } from "./mapCamera";
import { masked, uncertain, shadowLine, shadowSamples, shadowWindow, type ShadowGrid } from "./shadowGrid";

type Samples = ReturnType<typeof shadowSamples>;

const contourStyle: ShadowStyle = {
  masked: [72, 219, 255, 61],
  uncertainFill: "rgba(216,194,136,.03)",
  stripe: "rgba(229,206,148,.17)",
  stripeSpacing: 12,
  maskedRoute: "rgba(72,219,255,.74)",
  uncertainRoute: "rgba(235,202,129,.80)",
};

function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d")!;
}

function mask(grid: ShadowGrid, kind: number, style: ShadowStyle) {
  const ctx = surface(grid.width, grid.height);
  const image = ctx.createImageData(grid.width, grid.height);
  const color = kind === masked ? style.masked : [255, 255, 255, 255];
  for (let i = 0; i < grid.cells.length; i++) {
    if (grid.cells[i] === kind) image.data.set(color, 4 * i);
  }
  ctx.putImageData(image, 0, 0);
  return ctx.canvas;
}

// 图案按屏幕像素生成，地形掩膜按公里投影。两者只在视口变化时重新合成。
function hatch(ratio: number, style: ShadowStyle) {
  const size = Math.max(1, Math.round(style.stripeSpacing * ratio));
  const tile = surface(size, size);
  tile.fillStyle = style.uncertainFill;
  tile.fillRect(0, 0, size, size);
  tile.strokeStyle = style.stripe;
  tile.lineWidth = 1.1 * ratio;
  for (const x of [-size / 2, size / 2]) {
    tile.moveTo(x - size, 2 * size);
    tile.lineTo(x + 2 * size, -size);
  }
  tile.stroke();
  return tile.canvas;
}

function shadowPainter(grid: ShadowGrid, site: Site, style: ShadowStyle) {
  const cyan = mask(grid, masked, style);
  const stripes = site.radius > 0 ? mask(grid, uncertain, style) : undefined;
  const buffer = surface(1, 1);
  let last = "";
  return (ctx: CanvasRenderingContext2D) => {
    const { width, height } = ctx.canvas;
    const { a, e, f } = ctx.getTransform();
    const ratio = window.devicePixelRatio || 1;
    const key = [width, height, a, e, f, ratio].join();
    if (key !== last) {
      last = key;
      buffer.canvas.width = width;
      buffer.canvas.height = height;
      const scale = grid.step * a;
      const draw = (image: HTMLCanvasElement) => buffer.drawImage(image, e + grid.x * scale, f + grid.y * scale,
        grid.width * scale, grid.height * scale);
      if (stripes) {
        draw(stripes);
        buffer.globalCompositeOperation = "source-in";
        buffer.fillStyle = buffer.createPattern(hatch(ratio, style), "repeat")!;
        buffer.fillRect(0, 0, width, height);
        buffer.globalCompositeOperation = "source-over";
      }
      draw(cyan);
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(site.position.x, site.position.y, site.range ?? 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.resetTransform();
    ctx.drawImage(buffer.canvas, 0, 0);
    ctx.restore();
  };
}

function routePainter(samples: Samples, style: ShadowStyle) {
  let key = "";
  let paths: { masked: Path2D; uncertain: Path2D } | undefined;
  return (ctx: CanvasRenderingContext2D, route: RouteState, scale: number) => {
    const points = route.waypoints.map(w => w.position);
    const next = JSON.stringify(points);
    if (!paths || key !== next) {
      key = next;
      paths = { masked: new Path2D(), uncertain: new Path2D() };
      for (let i = 1; i < points.length; i++) {
        for (const span of shadowLine(samples.classify, points[i - 1], points[i])) {
          const path = paths[span.kind];
          path.moveTo(span.from.x, span.from.y);
          path.lineTo(span.to.x, span.to.y);
        }
      }
    }
    ctx.save();
    ctx.lineWidth = 7 / scale;
    ctx.strokeStyle = style.maskedRoute;
    ctx.stroke(paths.masked);
    ctx.strokeStyle = style.uncertainRoute;
    ctx.setLineDash([4 / scale, 4 / scale]);
    ctx.stroke(paths.uncertain);
    ctx.restore();
  };
}

export function useShadowLayer(field: HeightField, site: Site | undefined, view: Camera, style = contourStyle) {
  // 报告对象每帧可重建，只有可见数据变化才丢弃缓存。切换权限时即刻隔离旧图。
  const samples = useMemo(() => site?.range ? shadowSamples(field, site) : undefined,
    [field, site?.id, site?.position.x, site?.position.y, site?.range, site?.radius]);
  const { x, y, zoom } = view;
  const area = useMemo(() => samples && shadowWindow({ x, y, zoom }, samples.site), [samples, x, y, zoom]);
  const route = useMemo(() => samples && routePainter(samples, style), [samples, style]);
  const [ready, setReady] = useState<{ samples: Samples; area: typeof area; draw: ReturnType<typeof shadowPainter> }>();
  useEffect(() => {
    if (!samples || !area) {
      setReady(undefined);
      return;
    }
    const rows = samples.sample(area);
    let timer: number;
    // 分批计算视线，让出主线程处理手势。移动时未完的采样仍可由同一份报告复用。
    const chunk = () => {
      const end = performance.now() + 4;
      do {
        const result = rows.next();
        if (result.done) {
          setReady({ samples, area, draw: shadowPainter(result.value, samples.site, style) });
          return;
        }
      } while (performance.now() < end);
      timer = window.setTimeout(chunk, 0);
    };
    chunk();
    return () => window.clearTimeout(timer);
  }, [samples, area, style]);
  const current = ready?.samples === samples ? ready : undefined;
  return { route, draw: area && current?.draw, pending: !!area && current?.area !== area };
}
