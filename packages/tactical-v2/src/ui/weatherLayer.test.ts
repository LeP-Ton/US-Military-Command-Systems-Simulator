import { expect, it } from "vitest";
import { createRun } from "../game/gameReducer";
import { weatherMosaic } from "../domain/weatherMosaic";
import { drawWeatherLayer, weatherPalette } from "./weatherLayer";

const mission = createRun("WEATHER").currentMission!;
const cell = { ...mission.weather[0], x: 200.4, y: 100.7 };
const flat = { elevation: () => 0 };
const names = { CLOUD: "云", RAIN: "雨", FOG: "雾", STORM: "风暴" };

function render(weather: typeof mission.weather, elapsedMs = 0, showForecast = false, selectedId?: string) {
  const fills: { color: string; alpha: number; x: number; y: number; w: number; h: number }[] = [];
  const labels: string[] = [];
  const ctx = {
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, setLineDash() {},
    getTransform: () => ({ a: 1.37, d: 1.37, e: 21.5, f: 3.8 }), resetTransform() {},
    strokeText() {}, measureText: () => ({ width: 56 }),
    fillText: (text: string) => labels.push(text),
    fillRect: (x: number, y: number, w: number, h: number) =>
      fills.push({ color: String(ctx.fillStyle), alpha: ctx.globalAlpha, x, y, w, h }),
  } as unknown as CanvasRenderingContext2D;
  const weatherForecast = mission.weatherForecast.filter(f => f.weatherId === cell.id)
    .map(f => ({ ...f, estimatedPosition: { x: f.horizonSeconds * 8, y: 600 } }));
  drawWeatherLayer(ctx, { weather, weatherForecast, elapsedMs }, flat, 1, names, showForecast, [], selectedId, .78);
  return { fills, labels, weatherForecast };
}

it("实况按有效格着色，选中只提亮色块，重叠降低透明色浓度", () => {
  for (const kind of ["RAIN", "FOG", "CLOUD", "STORM"] as const) {
    const current = { ...cell, kind };
    const { fills, labels } = render([current]);
    expect(fills).toHaveLength(weatherMosaic(current, flat, 0).levels.filter(Boolean).length);
    expect(fills.every(f => f.alpha > 0 && f.alpha <= weatherPalette[kind].opacity)).toBe(true);
    expect(new Set(fills.map(f => f.color)).size).toBeGreaterThan(5);
    expect(labels).toEqual([names[kind]]);
    const selected = render([current], 0, false, current.id).fills;
    expect(selected).toHaveLength(fills.length);
    expect(selected.every(f => f.color === weatherPalette[kind].ink && f.alpha <= .38)).toBe(true);
    expect(render([current, { ...current }]).fills[0].alpha).toBeLessThan(fills[0].alpha);
  }
});

it("非整数缩放和平移时相邻色块共用像素边界，无缝且不重叠", () => {
  const { fills } = render([cell]);
  const { columns, levels } = weatherMosaic(cell, flat, 0);
  let index = 0;
  const tiles = Array.from(levels, level => level ? fills[index++] : undefined);
  tiles.forEach((tile, i) => {
    if (!tile) return;
    expect([tile.x, tile.y, tile.w, tile.h].every(Number.isInteger)).toBe(true);
    const left = i % columns && tiles[i - 1], above = tiles[i - columns];
    if (left) expect(left.x + left.w).toBe(tile.x);
    if (above) expect(above.y + above.h).toBe(tile.y);
  });
});

it("淡色预报与标签按任务时刻同步到期，实况保留", () => {
  for (const seconds of [0, 30, 60, 90]) {
    const { labels, fills, weatherForecast } = render([cell], seconds * 1000, true);
    const remaining = weatherForecast.filter(f => f.horizonSeconds > seconds);
    const count = remaining.reduce((n, f) => {
      const projected = { ...cell, ...f.estimatedPosition, ...f.estimatedSize, kind: f.kind };
      return n + weatherMosaic(projected, flat, f.horizonSeconds * 1000).levels.filter(Boolean).length;
    }, 0);
    expect(fills).toHaveLength(count + weatherMosaic(cell, flat, seconds * 1000).levels.filter(Boolean).length);
    expect(fills.slice(0, count).every(f => f.alpha < .08)).toBe(true);
    expect(labels.slice(1).map(s => s.split(" ")[0])).toEqual(remaining.map(f => "T+" + f.horizonSeconds));
  }
});

it("换型前后沿用同一渐变色与名称，仍然每格只绘制一次", () => {
  const changing = { ...cell, phaseSeconds: 0, evolutionPeriodSeconds: 60, initialKind: "CLOUD" as const };
  const before = render([{ ...changing, kind: "CLOUD" }], 59999.99);
  const after = render([{ ...changing, kind: "RAIN" }], 60000.01);
  expect(before.labels).toEqual(["云 → 雨"]);
  expect(after.labels).toEqual(before.labels);
  expect(before.fills.map(f => f.color)).toEqual(after.fills.map(f => f.color));
  expect(new Set(before.fills.map(f => f.x + "," + f.y)).size).toBe(before.fills.length);
  expect(render([{ ...changing, kind: "RAIN" }], 68000).labels).toEqual(["雨"]);
});
