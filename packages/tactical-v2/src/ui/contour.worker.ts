import { landscape } from "../geography/landscape";
import { contourRows, contourSizes } from "./contourRaster";

self.onmessage = ({ data: { seed, valley, version } }) => {
  const field = landscape(seed, valley ? "F-35A" : "F-117", version);
  for (const detail of [1, 2] as const) {
    const pixels = new Uint8ClampedArray(4 * contourSizes[detail] ** 2);
    for (const _ of contourRows(field, detail, pixels)) { /* 后台连续绘制 */ }
    self.postMessage({ detail, pixels }, { transfer: [pixels.buffer] });
  }
};
