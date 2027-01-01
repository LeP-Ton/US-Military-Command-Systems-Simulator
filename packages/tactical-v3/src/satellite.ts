import { drawWaterways } from "./waterways";
import { drawPicture } from "./picture";
import type { SatelliteLayer } from "@usaf/tactical-v2/edition";
import type { HeightField } from "@usaf/tactical-v2/terrain";
import { clamp, extentKm, landscape, type Landscape } from "@usaf/tactical-v2/geography/landscape";
import { rasterRows, renderSatellite, resolution } from "./raster";

export { renderSatellite };

// 门户与战术速览独立缓存，完整版只保留最近一张，避免跨任务累积大画布。
const previews = new WeakMap<HeightField, HTMLCanvasElement>();
const overview = new WeakMap<HeightField, HTMLCanvasElement>();
let latest: { field: HeightField; image: HTMLCanvasElement } | undefined;

function paint(raster: ImageData, tactical: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = raster.width;
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(raster, 0, 0);
  if (tactical) {
    rememberLight(canvas, raster.data);
    ctx.fillStyle = "rgba(3, 18, 22, .25)";
    ctx.fillRect(0, 0, raster.width, raster.height);
  }
  return canvas;
}

function preview(field: HeightField, seed: string, valley: boolean, tactical: boolean) {
  const cache = tactical ? overview : previews;
  const saved = cache.get(field);
  if (saved) return saved;
  const size = tactical ? 832 : 640;
  const raster = new ImageData(size, size);
  renderSatellite(field, seed, valley, size, raster.data);
  const image = paint(raster, tactical);
  cache.set(field, image);
  return image;
}

export function satelliteMap(seed: string, valley: boolean, coast = false) {
  return preview(landscape(seed, coast ? "F-35B" : valley ? "F-35A" : "F-117"), seed, valley, false);
}

// 全图缩小时按 3×3 像元取平均，防止亚像素农田闪烁。高倍率始终读取原图。
const reduced = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

function downsample(source: ImageData) {
  const side = source.width / 3, stride = source.width * 4;
  const result = new ImageData(side, side);
  const p = source.data;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const start = 3 * y * stride + x * 12;
      const dst = 4 * (y * side + x);
      for (let c = 0; c < 3; c++) {
        const a = start + c, b = a + stride, d = b + stride;
        result.data[dst + c] = (p[a] + p[a + 4] + p[a + 8] + p[b] + p[b + 4] + p[b + 8]
          + p[d] + p[d + 4] + p[d + 8]) / 9;
      }
      result.data[dst + 3] = 255;
    }
  }
  return result;
}

const drawBase: SatelliteLayer["drawBase"] = (ctx, image, field: Landscape, scale) => {
  const small = reduced.get(image);
  const targetWidth = ctx.getTransform().a * extentKm;
  ctx.drawImage(small && targetWidth <= small.width ? small : image, 0, 0, extentKm, extentKm);
  drawWaterways(ctx, field, scale);
};

const refine: SatelliteLayer["refine"] = (field, seed, valley, ready) => {
  if (latest?.field === field) {
    ready(latest.image);
    return () => {};
  }
  let worker: Worker | undefined;
  let timer: number | undefined;
  let disposed = false;
  function finish(raster: ImageData) {
    if (disposed) return;
    const image = paint(raster, true);
    reduced.set(image, paint(downsample(raster), true));
    latest = { field, image };
    ready(image);
  }
  function fallback() {
    worker?.terminate();
    if (disposed) return;
    const raster = new ImageData(resolution, resolution);
    const rows = rasterRows(field, seed, valley, resolution, raster.data);
    function chunk() {
      if (rows.next().done) finish(raster);
      else timer = window.setTimeout(chunk, 0);
    }
    chunk();
  }
  try {
    worker = new Worker(new URL("./raster.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = event => {
      worker?.terminate();
      finish(new ImageData(event.data, resolution, resolution));
    };
    worker.onerror = fallback;
    worker.postMessage({ seed, ...(field.coast ? { coast: true, layout: field.coast.layout, coastVersion: field.coast.version } : field.shore && { coast: true }), valley, legacy: !field.sampleStep, version: field.terrainVersion });
  } catch {
    fallback();
  }
  return () => {
    disposed = true;
    worker?.terminate();
    if (timer !== undefined) window.clearTimeout(timer);
  };
};

export const satelliteLayer: SatelliteLayer = {
  // 蓝灰斜纹区保留山脊明暗，浅青色与航线的薄荷绿、雷达的琥珀色分开。
  shadowStyle: {
    masked: [40, 211, 246, 58],
    uncertainFill: "rgba(121,159,187,.045)",
    stripe: "rgba(193,222,244,.25)",
    stripeSpacing: 15,
    maskedRoute: "rgba(73,224,255,.78)",
    uncertainRoute: "rgba(186,214,237,.76)",
  },
  map: (field, seed, valley) => latest?.field === field ? latest.image : preview(field, seed, valley, true),
  refine, drawBase, draw: drawPicture, lightAt,
};

// 每张影像仅在生成时采样一次粗略亮度，标签移动时不用从画布回读像素。
const brightness = new WeakMap<HTMLCanvasElement, Uint8Array>();
const cells = 64;

function rememberLight(map: HTMLCanvasElement, data: Uint8ClampedArray) {
  const grid = new Uint8Array(cells * cells);
  const step = map.width / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      let sum = 0, samples = 0;
      for (let dy = 2; dy < step; dy += 5) for (let dx = 2; dx < step; dx += 5) {
        const i = 4 * ((y * step + dy) * map.width + x * step + dx);
        samples++;
        sum += (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
      }
      grid[y * cells + x] = sum / samples;
    }
  }
  brightness.set(map, grid);
}

function lightAt(map: HTMLCanvasElement, x: number, y: number) {
  const index = (v: number) => Math.min(cells - 1, Math.floor(clamp(v) * cells));
  return (brightness.get(map)?.[index(y) * cells + index(x)] ?? 0) > 66;
}
