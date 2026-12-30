import { describe, expect, it, vi } from "vitest";
import { estimateShadow, type Site } from "../domain/shadow";
import { fullMap, reframe } from "./mapCamera";
import { masked, uncertain, shadowLine, shadowSamples, shadowWindow } from "./shadowGrid";

const site: Site = { id: "EW-01", position: { x: 500, y: 500 }, radius: 5, range: 300 };
const sample = (rows: ReturnType<ReturnType<typeof shadowSamples>["sample"]>) => {
  let next = rows.next();
  while (!next.done) next = rows.next();
  return next.value;
};

describe("第二代遮蔽图层", () => {
  it("随等高线分档，只请求视口与已知范围相交的格子", () => {
    const view = (zoom: number) => reframe(fullMap, zoom);
    expect([1, 1.79, 1.8, 3.69, 3.7, 6].map(z => shadowWindow(view(z), site)?.step))
      .toEqual([4, 4, 2, 2, 1, 1]);
    expect(shadowWindow(fullMap, site)).toEqual({ x: 50, y: 50, width: 150, height: 150, step: 4 });
    expect(shadowWindow(view(6), site)!.width).toBeLessThan(172);
    expect(shadowWindow({ x: 0, y: 0, zoom: 6 }, site)).toBeUndefined();
    expect(shadowWindow(fullMap, { ...site, range: undefined })).toBeUndefined();
  });

  it("放大后逐格与相同报告的中心点研判一致，平移复用同一地表采样", () => {
    const field = { sampleStep: 1, elevation: vi.fn((x: number) => x > 504 && x < 508 ? 12 : 0) };
    const layer = shadowSamples(field, site);
    const classify = estimateShadow(field, site);
    const area = { x: 500, y: 500, width: 28, height: 2, step: 1 };
    const grid = sample(layer.sample(area));
    expect(grid.cells).toContain(masked);
    expect(grid.cells).toContain(uncertain);
    grid.cells.forEach((kind, i) => {
      const point = { x: area.x + i % area.width + .5, y: area.y + Math.floor(i / area.width) + .5 };
      expect(kind === masked ? "masked" : kind === uncertain ? "uncertain" : "clear").toBe(classify(point));
    });
    field.elevation.mockClear();
    const sub = sample(layer.sample({ ...area, x: 502, width: 10, height: 1 }));
    expect(sub.cells).toEqual(grid.cells.slice(2, 12));
    expect(field.elevation).not.toHaveBeenCalled();
    const precise = shadowSamples(field, { ...site, radius: 0 });
    expect(sample(precise.sample(area)).cells).not.toContain(uncertain);
  });

  it("航线独立采样，保留一公里内的短段并合并相邻同类区间", () => {
    const from = { x: 0, y: 2 }, to = { x: 5, y: 2 };
    const classify = vi.fn(({ x }: { x: number }) => x < 2 ? "masked" as const : x < 3 ? "uncertain" as const : "clear" as const);
    expect(shadowLine(classify, from, to)).toEqual([
      { kind: "masked", from, to: { x: 2, y: 2 } },
      { kind: "uncertain", from: { x: 2, y: 2 }, to: { x: 3, y: 2 } },
    ]);
    expect(classify).toHaveBeenCalledTimes(5);
    expect(shadowLine(classify, to, to)).toEqual([]);
    expect(shadowLine(classify, from, { x: .2, y: 2 })).toHaveLength(1);
  });
});
