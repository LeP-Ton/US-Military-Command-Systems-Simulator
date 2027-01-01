import { clamp, coastMap, coastline, extentKm, type CoastLayout, type CoastVersion } from "@usaf/sim-core";

// 新布局允许同一行多次穿过海岸。只在任务切换时生成透明海面图层，保留经典陆地和网格。
export function classicCoast(seed: string, layout?: CoastLayout, version?: CoastVersion) {
  if (!layout) return legacyCoast(seed);
  const map = coastMap(seed, layout, version ?? 1);
  const layer = document.createElement("canvas");
  const size = 1600, step = extentKm / size;
  layer.width = layer.height = size;
  const ctx = layer.getContext("2d")!;
  const image = ctx.createImageData(size, size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j * size + i) * 4;
    const d = map.distance((i + .5) * step, (j + .5) * step);
    if (d > 1) continue;
    const edge = clamp(1 - Math.abs(d) / 1.1);
    image.data[k] = 7 + edge * 49;
    image.data[k + 1] = 25 + edge * 76;
    image.data[k + 2] = 34 + edge * 71;
    image.data[k + 3] = 255 * clamp(1 - d);
  }
  ctx.putImageData(image, 0, 0);
  return (context: CanvasRenderingContext2D) => context.drawImage(layer, 0, 0, extentKm, extentKm);
}

function legacyCoast(seed: string) {
  const shore = coastline(seed);
  const edge = new Path2D();
  edge.moveTo(shore(0), 0);
  for (let y = 1; y <= extentKm; y++) edge.lineTo(shore(y), y);
  const sea = new Path2D(edge);
  sea.lineTo(0, extentKm);
  sea.lineTo(0, 0);
  sea.closePath();
  return (ctx: CanvasRenderingContext2D, scale: number) => {
    ctx.save();
    ctx.fillStyle = "#071922";
    ctx.fill(sea);
    ctx.strokeStyle = "#386569";
    ctx.lineWidth = .85 / scale;
    ctx.lineJoin = "round";
    ctx.stroke(edge);
    ctx.restore();
  };
}
