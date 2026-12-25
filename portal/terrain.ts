import type { AircraftModel } from "../packages/tactical/src/config/aircraftProfiles";

// 虚构地形与航线共用 940 × 560 坐标。生成一次后直接复用，不参与战役随机数或动画循环。
export const mapWidth = 940;
export const mapHeight = 560;
const cache = new Map<AircraftModel, HTMLCanvasElement>();

function noise(x: number, y: number) {
  const sample = (a: number, b: number) => {
    const value = Math.sin(a * 78.913 + b * 123.76 + 31) * 8947.2;
    return value - Math.floor(value);
  };
  const a = Math.floor(x), b = Math.floor(y);
  const smooth = (n: number) => n * n * (3 - 2 * n);
  const u = smooth(x - a), v = smooth(y - b);
  return (1 - v) * ((1 - u) * sample(a, b) + u * sample(a + 1, b))
    + v * ((1 - u) * sample(a, b + 1) + u * sample(a + 1, b + 1));
}

// 岛心布局与示意图中的前进基地和任务区相对应，后方主基地位于西侧大陆。
const islands = [
  [450, 235, 105, 76], [748, 402, 110, 70], [610, 102, 74, 96], [832, 195, 79, 59],
  [577, 375, 30, 55], [360, 460, 56, 28], [715, 268, 34, 25], [471, 69, 26, 36],
];

function elevation(model: AircraftModel, x: number, y: number) {
  const u = x + .22 * y + 110 * noise(x / 280, y / 250);
  const v = y - .3 * x + 105 * noise(x / 290 + 3, y / 340);
  const slopes = .56 * noise(u / 260, v / 170) + .21 * noise(u / 120, v / 100);
  const detail = .1 * noise(u / 67, v / 50) + .046 * noise(u / 31, v / 24)
    + .022 * noise(u / 13, v / 11) + .008 * noise(u / 6, v / 5) - .088;
  if (model === "F-35B") {
    let shore = (232 - x + 68 * Math.cos(y / 67)) / 260;
    for (const [cx, cy, rx, ry] of islands) {
      const radius = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2);
      shore = Math.max(shore, .31 * (1 - radius));
    }
    return shore + detail * 1.55 + (slopes - .38) * .42;
  }
  if (model === "F-35A") {
    // 开阔平原的河谷和缓坡，等高线间距比山地更疏。
    const river = 520 + 105 * Math.sin(y / 98) + 36 * Math.cos(y / 36) + 9 * Math.sin(y / 14);
    const valley = Math.min(1, (Math.abs(x - river) - 6) / 150);
    return valley * (.12 + .32 * slopes) + .28 * detail;
  }
  return .38 + slopes + detail + .24 * Math.sin(x / 254 - y / 144 + 1.56) + .00056 * (x - 480);
}

export function terrain(model: AircraftModel) {
  const saved = cache.get(model);
  if (saved) return saved;

  const canvas = document.createElement("canvas");
  canvas.width = mapWidth * 2;
  canvas.height = mapHeight * 2;
  const context = canvas.getContext("2d")!;
  const raster = context.createImageData(canvas.width, canvas.height);
  // 每隔两个地图单位采样高程。输出时双线性插值，按局部坡度补偿等高线线宽。
  const heights = Array.from({ length: mapHeight / 2 + 1 }, (_, y) =>
    Float32Array.from({ length: mapWidth / 2 + 1 }, (_, x) => elevation(model, 2 * x, 2 * y)));
  const interval = model === "F-117" ? .032 : .043;
  for (let y = 0; y < canvas.height; y++) {
    const row = Math.floor(y / 4), v = (y % 4) / 4;
    const a = heights[row], b = heights[row + 1];
    for (let x = 0; x < canvas.width; x++) {
      const col = Math.floor(x / 4), u = (x % 4) / 4;
      const h = (1 - v) * (a[col] * (1 - u) + a[col + 1] * u) + v * (b[col] * (1 - u) + b[col + 1] * u);
      const slope = Math.abs(a[col] - b[col]) + Math.abs(a[col] - a[col + 1]);
      const band = Math.round(h / interval);
      let line = 0;
      if (Math.abs(h) < slope * .48) line = 1.75;
      else if (h > 0 && Math.abs(h - band * interval) < slope * .25) line = band % 4 === 0 ? 1 : .53;
      else if (h < 0 && Math.abs(h + .047) < slope * .23) line = .48;

      const sea = h < 0;
      const shade = sea ? 0 : Math.min(9, Math.max(-9, 800 * (b[col + 1] - a[col])));
      const land = sea ? 0 : .28 + Math.min(.65, h * .86);
      const depth = sea ? Math.max(0, 1 + 4 * h) : 0;
      const offset = (y * canvas.width + x) * 4;
      raster.data[offset] = 6 + land * 11 + line * 18 + shade * .7;
      raster.data[offset + 1] = 19 + land * 30 + line * 35 + shade + depth * 8;
      raster.data[offset + 2] = 18 + land * 23 + line * 25 + shade + depth * 10 + (sea ? 8 : 0);
      raster.data[offset + 3] = 255;
    }
  }
  context.putImageData(raster, 0, 0);
  cache.set(model, canvas);
  return canvas;
}
