import { clamp, extentKm, type Landscape } from "../geography/landscape";
import { courseWidths, lakeDepth, oldChannel, watershed } from "../geography/hydrology";

// 每层沿用同一高程零点，放大后在已有等高线之间补线。
export const contourSizes = [1280, 2560, 3840] as const;
export type Detail = 0 | 1 | 2;
export function contourDetail(zoom: number): Detail {
  return zoom < 1.8 ? 0 : zoom < 3.7 ? 1 : 2;
}

// 全图对几乎小于线宽的沟壑做制图概括。水岸、雾和遮蔽始终读取原始公里地表。
function overviewHeights(field: Landscape, size: number, step: number) {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = field.elevation((x + .5) * step, (y + .5) * step);
    }
  }
  // 对称三角核分两次一维卷积，边缘延续最近的有效值。
  const line = new Float32Array(size);
  for (const stride of [1, size]) {
    for (let i = 0; i < size; i++) {
      const start = stride === 1 ? i * size : i;
      for (let j = 0; j < size; j++) line[j] = heights[start + j * stride];
      for (let j = 0; j < size; j++) {
        let sum = 6 * line[j];
        for (let k = 1; k < 6; k++) {
          sum += (6 - k) * (line[Math.max(0, j - k)] + line[Math.min(size - 1, j + k)]);
        }
        heights[start + j * stride] = sum / 36;
      }
    }
  }
  return heights;
}

function lineInk(height: number, gradient: number, interval: number) {
  // 主线不因坡度中断。陡坡逐级淡出辅线，在开阔平原补充半等距线。
  const pitch = interval / gradient;
  const stroke = (multiple: number, width: number) => {
    const gap = interval * multiple;
    return clamp(1 - Math.abs(height - Math.round(height / gap) * gap) / (gradient * width));
  };
  return Math.max(stroke(4, 1.45),
    .65 * clamp((pitch * 2 - 2) / 3) * stroke(2, 1.2),
    .53 * clamp((pitch - 2.5) / 3) * stroke(1, 1.1),
    .36 * clamp((pitch - 12) / 10) * stroke(.5, 1));
}

// 按行迭代以便在不能创建后台线程的环境中分帧绘制。水面与等高线取同一地表的高程。
export function* contourRows(field: Landscape, detail: Detail, pixels: Uint8ClampedArray) {
  const size = contourSizes[detail], step = extentKm / size;
  const interval = 2.64 / (2 ** detail);
  const overview = detail === 0 ? overviewHeights(field, size, step) : undefined;
  const flow = watershed(field);
  const previous = new Float32Array(size);
  for (let j = 0; j < size; j++) {
    const y = (j + .5) * step;
    const river = field.water?.channel(y);
    const bend = river && oldChannel(flow, y, river.x);
    let left = overview?.[j * size] ?? field.elevation(0, y);
    for (let i = 0; i < size; i++) {
      const x = (i + .5) * step;
      const elevation = field.elevation(x, y);
      const h = overview?.[j * size + i] ?? elevation;
      const dx = h - left, dy = j ? h - previous[i] : 0;
      previous[i] = left = h;
      const gradient = Math.sqrt(dx * dx + dy * dy + .0000001);
      const ink = lineInk(h, gradient, interval);
      const shade = Math.max(-9, Math.min(9, (dx + dy) * 13 / step));
      const low = clamp((13 - h) / 8);
      let r = 5 + h * .23 + ink * 25 + shade * .5;
      let g = 17 + h * .66 + ink * 51 + shade + low * 10;
      let b = 16 + h * .53 + ink * 39 + shade * .86 + low * 14;
      let depth = lakeDepth(flow, x, y, elevation);
      if (bend && elevation < 9.4) depth = Math.max(depth, bend.radius - Math.abs(x - bend.x));
      if (depth > 0) {
        const shore = clamp(1 - depth * 2);
        r = 8 + shore * 10;
        g = 51 + shore * 34;
        b = 63 + shore * 34;
      }
      // 主河道以法向宽度成像，缩到不足一个像素时仍保留一根可辨认的水系线。
      if (river) {
        const width = Math.max(step * 1.65, river.width);
        const coverage = clamp(.5 + (.5 * width - Math.abs(x - river.x) * river.normal) / step);
        r += (35 - r) * coverage;
        g += (111 - g) * coverage;
        b += (134 - b) * coverage;
      }
      const k = 4 * (j * size + i);
      pixels[k] = r;
      pixels[k + 1] = g;
      pixels[k + 2] = b;
      pixels[k + 3] = 255;
    }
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
