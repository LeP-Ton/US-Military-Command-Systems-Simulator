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

export function regionalContourMap(field: Landscape, zoom: number) {
  const sheets = sheetsFor(field);
  if (!sheets.images[0]) {
    const size = contourSizes[0];
    const image = new ImageData(size, size);
    for (const _ of contourRows(field, 0, image.data)) { /* 首屏全图 */ }
    paint(sheets, 0, image);
  }
  return sheets.images[Math.min(contourDetail(zoom), sheets.images.length - 1)];
}

export function refineContours(field: Landscape, seed: string, valley: boolean, refresh: () => void) {
  const sheets = sheetsFor(field);
  if (sheets.images[2]) return;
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
    function start(detail: 1 | 2) {
      const size = contourSizes[detail];
      const image = new ImageData(size, size);
      const rows = contourRows(field, detail, image.data);
      function chunk() {
        const end = performance.now() + 6;
        do {
          if (rows.next().done) {
            finish(detail, image);
            if (detail === 1) start(2);
            return;
          }
        } while (performance.now() < end);
        frame = requestAnimationFrame(chunk);
      }
      frame = requestAnimationFrame(chunk);
    }
    start(sheets.images[1] ? 2 : 1);
  }
  try {
    worker = new Worker(new URL("./contour.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: { detail, pixels } }: MessageEvent<{ detail: Detail; pixels: Uint8ClampedArray }>) => {
      if (detail === 2) worker?.terminate();
      finish(detail, new ImageData(pixels, contourSizes[detail]));
    };
    worker.onerror = fallback;
    worker.postMessage({ seed, valley, version: field.terrainVersion });
  } catch {
    fallback();
  }
  return () => {
    disposed = true;
    worker?.terminate();
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}
