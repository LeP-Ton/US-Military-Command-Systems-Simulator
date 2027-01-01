import type { Landscape } from "../geography/landscape";
import { contourDetail, contourRows, contourSizes, traceStreams, type Detail } from "./contourRaster";

// 只保留当前任务的一套底图。缩放、航点编辑和选站都不重新采样地形。
type Sheets = { field: Landscape; images: HTMLCanvasElement[] };
let latest: Sheets | undefined;
function sheetsFor(field: Landscape) {
  if (latest?.field !== field) latest = { field, images: [] };
  return latest;
}

function paint(sheets: Sheets, detail: Detail, image: ImageData) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = image.width;
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(image, 0, 0);
  traceStreams(ctx, sheets.field, detail);
  sheets.images[detail] = canvas;
}

// 三代可以从全图直接跳到最高档，中间档未生成时沿用已有的较低档。
export function cachedContourMap(field: Landscape, detail: Detail) {
  if (latest?.field !== field) return;
  const { images } = latest;
  return images[detail] ?? (detail === 2 ? images[1] : undefined) ?? images[0];
}

export function regionalContourMap(field: Landscape, zoom: number) {
  const sheets = sheetsFor(field);
  if (!sheets.images[0]) {
    const size = contourSizes[0];
    const image = new ImageData(size, size);
    for (const _ of contourRows(field, 0, image.data)) { /* 首屏全图 */ }
    paint(sheets, 0, image);
  }
  return cachedContourMap(field, contourDetail(zoom)) ?? sheets.images[0];
}

export function refineContours(field: Landscape, seed: string, valley: boolean, refresh: () => void, requested?: Detail) {
  const sheets = sheetsFor(field);
  // 二代首屏同步绘制，后台依次补齐两档。三代只在切图后生成预览和当前所需档位。
  const plan: Detail[] = requested === undefined ? [1, 2] : requested === 0 ? [0] : [0, requested];
  const levels = plan.filter(level => !sheets.images[level]);
  if (!levels.length) return;
  let worker: Worker | undefined;
  let frame: number | undefined;
  let disposed = false;
  function finish(detail: Detail, image: ImageData) {
    if (disposed) return;
    paint(sheets, detail, image);
    refresh();
  }
  function fallback() {
    worker?.terminate();
    if (disposed) return;
    function start(index: number): void {
      const detail = levels[index];
      if (detail === undefined || disposed) return;
      if (sheets.images[detail]) return start(index + 1);
      const size = contourSizes[detail];
      const image = new ImageData(size, size);
      const rows = contourRows(field, detail, image.data);
      function chunk() {
        const end = performance.now() + 6;
        do {
          if (rows.next().done) {
            finish(detail, image);
            start(index + 1);
            return;
          }
        } while (performance.now() < end);
        frame = requestAnimationFrame(chunk);
      }
      frame = requestAnimationFrame(chunk);
    }
    start(0);
  }
  try {
    worker = new Worker(new URL("./contour.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: { detail, pixels } }: MessageEvent<{ detail: Detail; pixels: Uint8ClampedArray }>) => {
      if (disposed) return;
      if (detail === levels[levels.length - 1]) worker?.terminate();
      finish(detail, new ImageData(pixels, contourSizes[detail]));
    };
    worker.onerror = fallback;
    worker.postMessage({ seed, ...(field.coast ? { coast: true, layout: field.coast.layout, coastVersion: field.coast.version } : field.shore && { coast: true }), valley, version: field.terrainVersion, levels });
  } catch {
    fallback();
  }
  return () => {
    disposed = true;
    worker?.terminate();
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}
