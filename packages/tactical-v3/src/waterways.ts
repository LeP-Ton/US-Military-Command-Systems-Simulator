import { temperate, type Region } from "@usaf/tactical-v2/geography/region";
import { clamp, extentKm, mix, type Landscape } from "@usaf/tactical-v2/geography/landscape";
import { courseWidths, watershed, type Course } from "@usaf/tactical-v2/geography/hydrology";

// 各级河段保留物理宽度，像元不足一格时按覆盖比例混色。
export function paintCourses(courses: Course[], size: number, pixels: Uint8ClampedArray, region: Region) {
  const dry = !region.perennialStreams;
  const scale = size / extentKm;
  for (const { tier, points } of courses) {
    const radius = courseWidths[tier] * scale * .5;
    for (let n = 2; n < points.length; n += 2) {
      const x = points[n - 2] * scale, y = points[n - 1] * scale;
      const dx = points[n] * scale - x, dy = points[n + 1] * scale - y;
      const length2 = dx * dx + dy * dy;
      if (!length2) continue;
      const top = Math.max(0, Math.floor(y + Math.min(0, dy) - radius));
      const bottom = Math.min(size, Math.ceil(y + Math.max(0, dy) + radius + 1));
      const left = Math.max(0, Math.floor(x + Math.min(0, dx) - radius));
      const right = Math.min(size, Math.ceil(x + Math.max(0, dx) + radius + 1));
      for (let j = top; j < bottom; j++) for (let i = left; i < right; i++) {
        const t = clamp(((i - x) * dx + (j - y) * dy) / length2);
        const u = i - x - t * dx, v = j - y - t * dy;
        const amount = clamp(Math.min(2 * radius, radius + .56 - Math.sqrt(u * u + v * v)));
        if (!amount) continue;
        const k = 4 * (j * size + i);
        if (dry) {
          // 保留原有光照起伏，谷底冲积物只比两岸略亮。
          const silt = amount * clamp((pixels[k] - pixels[k + 1]) * .12) * (.4 + .055 * tier);
          pixels[k] = mix(pixels[k], pixels[k] * .48 + 124, silt);
          pixels[k + 1] = mix(pixels[k + 1], pixels[k + 1] * .48 + 108, silt);
          pixels[k + 2] = mix(pixels[k + 2], pixels[k + 2] * .48 + 83, silt);
          continue;
        }
        pixels[k] = mix(pixels[k], 29, amount);
        pixels[k + 1] = mix(pixels[k + 1], 106, amount);
        pixels[k + 2] = mix(pixels[k + 2], 129, amount);
      }
    }
  }
}

const paths = new WeakMap<Landscape, Path2D[]>();
// 缩小时增补干流和一级支流，放大后逐级显露小支流。所有线段仍按地图坐标裁切。
export function drawWaterways(ctx: CanvasRenderingContext2D, field: Landscape, scale: number) {
  if (!field.sampleStep || scale <= 0) return;
  let levels = paths.get(field);
  if (!levels) {
    levels = Array.from({ length: 5 }, () => new Path2D());
    for (const { tier, points } of watershed(field).courses) {
      const path = levels[tier];
      path.moveTo(points[0], points[1]);
      for (let n = 2; n < points.length; n += 2) path.lineTo(points[n], points[n + 1]);
    }
    if (field.water) {
      for (let y = 0; y <= extentKm; y += .5) levels[4].lineTo(field.water.channel(y).x, y);
    }
    paths.set(field, levels);
  }
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const dry = !(field.region ?? temperate).perennialStreams;
  for (let tier = 0; tier < levels.length; tier++) {
    const visibility = tier === 0 ? clamp((scale - 1.65) * .68) : tier === 1 ? clamp(scale - .43) : 1;
    const width = [.61, .75, .89, 1.13, 1.25][tier];
    const opacity = [.47, .58, .71, .77, .83][tier];
    const fade = clamp(1.55 - scale * (courseWidths[tier] ?? 1) / width);
    if (visibility * fade <= 0) continue;
    const wadi = dry && tier < 4;
    ctx.strokeStyle = wadi ? "#dbbd89" : "#4698ab";
    ctx.globalAlpha = visibility * opacity * fade * (wadi ? .46 : 1);
    ctx.lineWidth = width / scale;
    ctx.stroke(levels[tier]);
  }
  ctx.restore();
}
