import { weatherPhase, type WeatherPhase } from "../domain/weatherPhase";
import { mix } from "../domain/weatherDensity";
import { gameConfig } from "../../../tactical/src/config/gameConfig";
import type { MissionSession, WeatherCell, WeatherForecast, WeatherKind } from "../../../tactical/src/domain/types";
import type { RouteObstacle } from "../../../tactical/src/ui/routePath";
import type { HeightField } from "../domain/terrain";
import { inWeather, weatherLevels, weatherMosaic } from "../domain/weatherMosaic";

// 暖色留给告警和敌方态势。雾用浅灰绿，风暴用蓝紫，避免与雷达热力图混淆。
export const weatherPalette = {
  CLOUD: { fill: "#56dfef", ink: "#a5f2ff", opacity: .33 },
  FOG:   { fill: "#cce3d3", ink: "#e3f1e6", opacity: .30 },
  RAIN:  { fill: "#3899ff", ink: "#8dcaff", opacity: .37 },
  STORM: { fill: "#a47aff", ink: "#d3bbff", opacity: .38 },
} as const;

function mixColor(a: string, b: string, t: number) {
  if (a === b || t === 0) return a;
  return "#" + [1, 3, 5].map(i => {
    const value = mix(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), t);
    return Math.round(value).toString(16).padStart(2, "0");
  }).join("");
}

export function weatherAppearance(phase: WeatherPhase, names: Record<WeatherKind, string>) {
  const { from, to, blend } = phase;
  const a = weatherPalette[from], b = weatherPalette[to];
  return {
    fill: mixColor(a.fill, b.fill, blend),
    ink: mixColor(a.ink, b.ink, blend),
    opacity: mix(a.opacity, b.opacity, blend),
    name: from === to ? names[from] : `${names[from]} → ${names[to]}`,
  };
}

type Bounds = Pick<WeatherCell, "x" | "y" | "width" | "height">;

// 预报位置和大小在任务开始时已确定。复用投影对象，避免每帧重新采样预报雾区的高程。
const projections = new WeakMap<WeatherForecast, WeatherCell>();

export function drawWeatherLayer(
  ctx: CanvasRenderingContext2D, mission: Pick<MissionSession, "weather" | "weatherForecast" | "elapsedMs">,
  terrain: HeightField, scale: number, names: Record<WeatherKind, string>, showForecast: boolean,
  obstacles: RouteObstacle[], selectedId: string | undefined, pulse: number, satellite = false,
) {
  const { width, height } = gameConfig.world;
  if (scale <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.setLineDash([]);
  ctx.lineJoin = "round";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  // 优先放置实况名称。避开飞机、目标、航点、雷达和已放置的天气标签。
  function label(box: Bounds, ink: string, text: string, forecast = false) {
    if (box.x >= width || box.y >= height || box.x + box.width <= 0 || box.y + box.height <= 0) return;
    const size = satellite ? (forecast ? 10 : 12) : (forecast ? 9 : 11);
    ctx.font = `${forecast ? "500" : "bold"} ${size / scale}px monospace`;
    const w = ctx.measureText(text).width * scale;
    const cx = (box.x + box.width / 2) * scale;
    const top = box.y * scale, bottom = (box.y + box.height) * scale;
    const center = (top + bottom) / 2;
    const candidates = forecast ? [top - 6, bottom + 6, top + 8, bottom - 8] : [center, center - 15, center + 15, top - 8, bottom + 8];
    for (const y of candidates) {
      const x = Math.max(4, Math.min(cx - w / 2, width * scale - w - 4));
      if (y < size || y > height * scale - size || obstacles.some(b =>
        x + w + 4 > b.x && x - 4 < b.x + b.width && y + size / 2 + 3 > b.y && y - size / 2 - 3 < b.y + b.height)) continue;
      if (satellite && !forecast) {
        ctx.fillStyle = "rgba(4, 17, 24, .78)";
        ctx.fillRect((x - 3) / scale, (y - size / 2 - 2) / scale, (w + 6) / scale, (size + 4) / scale);
      }
      ctx.globalAlpha = forecast ? (satellite ? .88 : .72) : .96;
      ctx.lineWidth = (forecast ? 2.5 : 3.5) / scale;
      ctx.strokeStyle = "#061311";
      ctx.fillStyle = ink;
      ctx.strokeText(text, x / scale, y / scale);
      ctx.fillText(text, x / scale, y / scale);
      obstacles.push({ x, y: y - size / 2, width: w, height: size });
      return;
    }
  }

  const visible = mission.weather.filter(c => c.x < width && c.y < height && c.x + c.width > 0 && c.y + c.height > 0);
  // 预报只使用带误差的位置、尺度与预报类型，在出动前确定的绝对时刻过期。
  const forecasts = showForecast ? mission.weatherForecast.flatMap(forecast => {
    if (forecast.horizonSeconds * 1000 <= mission.elapsedMs) return [];
    const cell = mission.weather.find(c => c.id === forecast.weatherId);
    if (!cell) return [];
    let projected = projections.get(forecast);
    if (!projected) {
      projected = { ...cell, kind: forecast.kind, ...forecast.estimatedPosition, ...forecast.estimatedSize };
      projections.set(forecast, projected);
    }
    return [{ forecast, projected }];
  }) : [];
  // 在画布物理像素上共用相邻格的分界坐标，避免缩放、漂移时产生抗锯齿细缝或重叠暗线。
  const { a, d, e, f } = ctx.getTransform();
  ctx.save();
  ctx.resetTransform();
  function fillMosaic(cell: WeatherCell, elapsedMs: number, forecastOpacity?: number) {
    const phase = weatherPhase(cell, elapsedMs);
    const palette = weatherAppearance(phase, names);
    const { columns, rows, levels } = weatherMosaic(cell, terrain, elapsedMs);
    const dx = cell.width / columns, dy = cell.height / rows;
    const xs = Array.from({ length: columns + 1 }, (_, i) => Math.round((cell.x + i * dx) * a + e));
    const ys = Array.from({ length: rows + 1 }, (_, i) => Math.round((cell.y + i * dy) * d + f));
    const selected = forecastOpacity === undefined && cell.id === selectedId;
    const strength = Math.min(1, .78 + (1 - phase.detection) * .45);
    const colors = Array.from({ length: weatherLevels + 1 }, (_, level) =>
      mixColor(palette.fill, palette.ink, .58 * (level / weatherLevels) ** 2));
    ctx.fillStyle = palette.fill;
    levels.forEach((level, i) => {
      if (!level) return;
      const col = i % columns, row = Math.floor(i / columns);
      if (forecastOpacity !== undefined) {
        ctx.globalAlpha = forecastOpacity;
      } else {
        const center = { x: cell.x + (col + .5) * dx, y: cell.y + (row + .5) * dy };
        const overlap = visible.some(other => other !== cell && inWeather(center, other, terrain, elapsedMs));
        ctx.fillStyle = selected ? palette.ink : colors[level];
        const opacity = palette.opacity * strength * (.18 + .82 * level / weatherLevels) * (satellite ? 1.24 : 1);
        ctx.globalAlpha = Math.min(satellite ? .43 : .38, opacity + (selected ? pulse * .10 : 0)) * (overlap ? .66 : 1);
      }
      ctx.fillRect(xs[col], ys[row], xs[col + 1] - xs[col], ys[row + 1] - ys[row]);
    });
    return palette;
  }

  // 预报淡铺在实况下方，选中时只提亮实况色块。
  for (const { forecast, projected } of forecasts) {
    fillMosaic(projected, forecast.horizonSeconds * 1000, { 高: .075, 中: .05, 低: .035 }[forecast.confidence]);
  }
  const live = visible.map(cell => ({ cell, palette: fillMosaic(cell, mission.elapsedMs) }));
  ctx.restore();
  for (const { cell, palette } of live) label(cell, palette.ink, palette.name);
  for (const { forecast, projected } of forecasts) {
    label(projected, weatherPalette[forecast.kind].ink, `T+${forecast.horizonSeconds} ${names[forecast.kind]}`, true);
  }
  ctx.restore();
}
