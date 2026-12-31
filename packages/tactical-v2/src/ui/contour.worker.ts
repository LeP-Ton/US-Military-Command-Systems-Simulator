import { landscape } from "../geography/landscape";
import type { TerrainVersion } from "../geography/classic";
import { contourRows, contourSizes, type Detail } from "./contourRaster";

type Request = { seed: string; valley: boolean; version?: TerrainVersion; levels: Detail[] };
self.onmessage = ({ data: { seed, valley, version, levels } }: MessageEvent<Request>) => {
  const field = landscape(seed, valley ? "F-35A" : "F-117", version);
  for (const detail of levels) {
    const pixels = new Uint8ClampedArray(4 * contourSizes[detail] ** 2);
    for (const _ of contourRows(field, detail, pixels)) { /* 后台连续绘制 */ }
    self.postMessage({ detail, pixels }, { transfer: [pixels.buffer] });
  }
};
