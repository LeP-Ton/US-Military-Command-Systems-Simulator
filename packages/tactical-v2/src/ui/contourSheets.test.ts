import { afterEach, expect, it, vi } from "vitest";
import type { Landscape } from "../geography/landscape";
import * as raster from "./contourRaster";
import { cachedContourMap, refineContours } from "./contourSheets";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("三代直接打开近景后可单独补中间档，已生成的图幅只供同一地表复用", () => {
  const field = { terrainVersion: "km-2" } as Landscape;
  const refresh = vi.fn(), postMessage = vi.fn();
  let deliver: (detail: raster.Detail) => void;
  vi.stubGlobal("Worker", class {
    postMessage = postMessage;
    terminate() {}
    set onmessage(receive: (event: { data: { detail: raster.Detail } }) => void) {
      deliver = detail => receive({ data: { detail } });
    }
  });
  vi.stubGlobal("ImageData", class { constructor(_pixels: unknown, public width: number) {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ putImageData: vi.fn() } as unknown as CanvasRenderingContext2D);
  vi.spyOn(raster, "traceStreams").mockImplementation(() => {});

  refineContours(field, "AMAZON", true, refresh, 2);
  expect(postMessage).toHaveBeenCalledWith({ seed: "AMAZON", valley: true, version: "km-2", levels: [0, 2] });
  deliver!(0);
  const preview = cachedContourMap(field, 2);
  expect(preview?.width).toBe(1280);
  deliver!(2);
  expect(cachedContourMap(field, 2)?.width).toBe(3840);
  expect(cachedContourMap(field, 1)).toBe(preview);
  expect(cachedContourMap({ ...field }, 2)).toBeUndefined();
  refineContours(field, "AMAZON", true, refresh, 1);
  expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ levels: [1] }));
  deliver!(1);
  expect(cachedContourMap(field, 1)?.width).toBe(2560);
  refineContours(field, "AMAZON", true, refresh, 2);
  expect(postMessage).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(3);
});
