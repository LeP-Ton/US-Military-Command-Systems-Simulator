import type { HeightField } from "../domain/terrain";

const maps = new WeakMap<HeightField, HTMLCanvasElement>();

// 沿用门户的高程分带、坡度补偿和明暗层次。在离屏画布生成，静态图不随模拟帧刷新。
export function contourMap(field: HeightField) {
  const cached = maps.get(field);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  const size = 1400;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const raster = ctx.createImageData(size, size);
  const prev = new Float32Array(size);
  const interval = 1.32;
  for (let y = 0; y < size; y++) {
    let left = field.elevation(0, y * 1000 / size);
    for (let x = 0; x < size; x++) {
      const h = field.elevation(x * 1000 / size, y * 1000 / size);
      const dx = h - left, dy = y ? h - prev[x] : 0;
      const slope = Math.abs(dx) + Math.abs(dy);
      const band = Math.round(h / interval);
      const ink = Math.max(0, 1 - Math.abs(h - interval * band) / (.001 + slope * 1.1)) * (band % 4 === 0 ? 1 : .54);
      const shade = Math.min(7, Math.max(-7, (dx + dy) * 32));
      const i = 4 * (y * size + x);
      raster.data[i] = 5 + h * .23 + ink * 25 + shade * .5;
      raster.data[i + 1] = 17 + h * .66 + ink * 48 + shade;
      raster.data[i + 2] = 16 + h * .53 + ink * 35 + shade * .86;
      // 低处转为冷青色，明暗与等高线仍由同一份高程驱动。
      const lowland = Math.max(0, Math.min(1, (12 - h) / 5));
      raster.data[i + 1] += lowland * 28;
      raster.data[i + 2] += lowland * 39;
      raster.data[i + 3] = 255;
      prev[x] = left = h;
    }
  }
  ctx.putImageData(raster, 0, 0);
  maps.set(field, canvas);
  return canvas;
}
