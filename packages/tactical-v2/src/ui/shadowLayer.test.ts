import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Site } from "../domain/shadow";
import type { ShadowStyle } from "../edition";
import { fullMap, reframe } from "./mapCamera";
import { useShadowLayer } from "./shadowLayer";

const field = { sampleStep: 1, elevation: () => 0 };
const report: Site = { id: "EW-01", position: { x: 500, y: 500 }, range: 8, radius: 1 };
const style: ShadowStyle = {
  masked: [40, 211, 246, 58], uncertainFill: "#809baf0c", stripe: "#c1def440",
  stripeSpacing: 15, maskedRoute: "#52e7ff", uncertainRoute: "#afcde2",
};

afterEach(() => { vi.restoreAllMocks(); });

it("注入卫星图配色后遮蔽采样逐档细化，屏幕斜纹和航线研判保持不变", () => {
  const widths: number[] = [];
  const patterns: number[] = [];
  const context = {
    canvas: { width: 500, height: 500 },
    createImageData(width: number, height: number) {
      widths.push(width);
      return { data: new Uint8ClampedArray(width * height * 4) };
    },
    createPattern(tile: HTMLCanvasElement) { patterns.push(tile.width); },
    getTransform: () => ({ a: 1, e: 0, f: 0 }),
    save() {}, restore() {}, putImageData() {}, drawImage() {}, beginPath() {}, stroke() {},
    moveTo() {}, lineTo() {}, fillRect() {}, arc() {}, clip() {}, resetTransform() {},
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return { ...context, canvas: this } as unknown as CanvasRenderingContext2D;
  });
  vi.spyOn(performance, "now").mockReturnValue(0);
  const { result, rerender } = renderHook(({ zoom, site }: { zoom: number; site: Site }) =>
    useShadowLayer(field, site, reframe(fullMap, zoom), style), { initialProps: { zoom: 1, site: report } });
  const route = result.current.route;
  expect(route).toBeDefined();
  for (const zoom of [1, 3, 6]) {
    rerender({ zoom, site: { ...report } });
    expect(result.current.route).toBe(route);
    result.current.draw!(context as unknown as CanvasRenderingContext2D);
  }
  // 直径 16 km，分别绘制遮蔽和不确定两张掩膜。
  expect(widths).toEqual([4, 4, 8, 8, 16, 16]);
  expect(patterns).toEqual([15, 15, 15]);
  rerender({ zoom: 6, site: { ...report, range: undefined } });
  expect(result.current.draw).toBeUndefined();
  expect(result.current.route).toBeUndefined();
  expect(result.current.pending).toBe(false);
});

it("站点覆盖与视口不相交时仍独立研判整条航线", () => {
  const view = reframe(fullMap, 6, { x: 0, y: 0 });
  const { result } = renderHook(() => useShadowLayer(field, report, view, style));
  expect(result.current.route).toBeDefined();
  expect(result.current.draw).toBeUndefined();
  expect(result.current.pending).toBe(false);
});
