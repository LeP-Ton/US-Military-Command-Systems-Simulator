import { coastalProfile } from "../geography/coast";
import { clamp, extentKm, mix, type Landscape } from "../geography/landscape";
import { courseWidths, lakeDepth, oldChannel, watershed } from "../geography/hydrology";
import { contourRelief, heightPalette, heightRows, lineInk, stride } from "./contourRelief";

// 每层沿用同一高程零点，放大后在已有等高线之间补线。
export const contourSizes = [1280, 2560, 3840] as const;
export type Detail = 0 | 1 | 2;
export function contourDetail(zoom: number): Detail {
  return zoom < 1.8 ? 0 : zoom < 3.7 ? 1 : 2;
}

// 按行迭代以便在不能创建后台线程的环境中分帧绘制。水面与等高线取同一地表的高程。
export function* contourRows(field: Landscape, detail: Detail, pixels: Uint8ClampedArray) {
  const size = contourSizes[detail], step = extentKm / size;
  const interval = 2.64 / (2 ** detail);
  // 地图放大后逐级缩小平滑窗口，细节来自原始高程，未叠加新的地形噪声。
  const { heights, shade } = yield* contourRelief(field, [4, 2, 1][detail]);
  const flow = watershed(field);
  const coast = field.shore && coastalProfile(field.shore);
  const readRow = heightRows(heights, size);
  const heightColor = heightPalette();
  let current = readRow(0), previous = current;
  for (let j = 0; j < size; j++) {
    const next = j + 1 < size ? readRow(j + 1) : current;
    const y = (j + .5) * step;
    const river = field.water?.channel(y);
    const shore = coast?.(y);
    const bend = river && oldChannel(flow, y, river.x);
    const row = Math.floor(y) * stride, v = y - Math.floor(y);
    for (let i = 0; i < size; i++) {
      const x = (i + .5) * step, u = x - Math.floor(x);
      const upper = row + Math.floor(x), lower = upper + stride;
      const h = current[i], left = current[Math.max(i - 1, 0)], right = current[Math.min(i + 1, size - 1)];
      const dx = (right - left) / 2, dy = (next[i] - previous[i]) / 2;
      const curvature = Math.abs(left + right + previous[i] + next[i] - 4 * h);
      const ink = lineInk(h, Math.sqrt(dx * dx + dy * dy), interval, curvature);
      const light = mix(mix(shade[upper], shade[upper + 1], u), mix(shade[lower], shade[lower + 1], u), v);
      const color = heightColor(h);
      let r = color.r + ink * 29 + light * .72;
      let g = color.g + ink * 54 + light;
      let b = color.b + ink * 42 + light * .84;
      // 湖岸和旧河道仍按模拟地表判断，避免线条平滑改变水域边界。
      const elevation = field.elevation(x, y);
      let depth = lakeDepth(flow, x, y, elevation);
      if (bend && elevation < 9.4) depth = Math.max(depth, bend.radius - Math.abs(x - bend.x));
      if (depth > 0) {
        const bank = clamp(1 - depth * 2);
        r = 8 + bank * 10;
        g = 51 + bank * 34;
        b = 63 + bank * 34;
      }
      // 主河道以法向宽度成像，缩到不足一个像素时仍保留一根可辨认的水系线。
      if (river) {
        const width = Math.max(step * 1.65, river.width);
        const coverage = clamp(.5 + (.5 * width - Math.abs(x - river.x) * river.normal) / step);
        r += (35 - r) * coverage;
        g += (111 - g) * coverage;
        b += (134 - b) * coverage;
      }
      const inland = field.coast?.distance(x, y);
      const offset = inland !== undefined ? -inland / step : shore ? (shore.x - x) * shore.normal / step : -1;
      if (offset > -1) {
        // 延用湖泊的蓝绿色，向外海压暗。岸线和浅水线按图幅像素收细。
        const d = inland !== undefined ? Math.abs(inland) : shore!.distance(x);
        const shelf = clamp(1 - d / 80) ** 3;
        // 岸线两侧按像素覆盖率混色，斜岸放大后仍保持连贯。
        const cover = clamp(.5 + offset);
        const edge = clamp(1 - Math.abs(offset));
        const line = clamp(1 - Math.abs(d - 12) / step) + .55 * clamp(1 - Math.abs(d - 34) / step);
        r = mix(r, 5 + 3 * shelf + 4 * line, cover) + 20 * edge;
        g = mix(g, 25 + 26 * shelf + 13 * line, cover) + 45 * edge;
        b = mix(b, 34 + 29 * shelf + 15 * line, cover) + 44 * edge;
      }
      const k = 4 * (j * size + i);
      pixels[k] = r;
      pixels[k + 1] = g;
      pixels[k + 2] = b;
      pixels[k + 3] = 255;
    }
    previous = current;
    current = next;
    if (j % 16 === 15) yield;
  }
}

// 省略全图上密集的细支流。干旱地区按真实汇流路径画断续干沟，避免误读为常年河流。
export function traceStreams(ctx: CanvasRenderingContext2D, field: Landscape, detail: Detail) {
  const dry = field.region?.perennialStreams === false;
  const scale = contourSizes[detail] / extentKm;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = dry ? "#af9c6e" : "#3895ac";
  if (dry) ctx.setLineDash([3 / scale, 4 / scale]);
  const { courses } = watershed(field);
  for (let tier = 2 - detail; tier <= 3; tier++) {
    ctx.globalAlpha = (dry ? .37 : .72) * (.4 + .2 * tier);
    ctx.lineWidth = Math.max((.78 + .24 * tier) / scale, courseWidths[tier]);
    ctx.beginPath();
    for (const course of courses) {
      if (course.tier !== tier) continue;
      const { points } = course;
      ctx.moveTo(points[0], points[1]);
      for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    }
    ctx.stroke();
  }
  ctx.restore();
}
