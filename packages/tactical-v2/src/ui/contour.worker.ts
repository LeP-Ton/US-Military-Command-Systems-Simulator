import { landscape } from "../geography/landscape";
import type { TerrainVersion } from "../geography/classic";
import { contourRows, contourSizes, type Detail } from "./contourRaster";

type Request = {
  seed: string; coast?: boolean; valley: boolean; version?: TerrainVersion; levels: Detail[];
  coastVersion?: import("@usaf/sim-core").CoastVersion;
  layout?: import("@usaf/sim-core").CoastLayout;
};
self.onmessage = ({ data: { seed, coast, layout, coastVersion, valley, version, levels } }: MessageEvent<Request>) => {
  const field = landscape(seed, coast ? "F-35B" : valley ? "F-35A" : "F-117", version, layout, coastVersion);
  for (const detail of levels) {
    const pixels = new Uint8ClampedArray(4 * contourSizes[detail] ** 2);
    for (const _ of contourRows(field, detail, pixels)) { /* 后台连续绘制 */ }
    self.postMessage({ detail, pixels }, { transfer: [pixels.buffer] });
  }
};
