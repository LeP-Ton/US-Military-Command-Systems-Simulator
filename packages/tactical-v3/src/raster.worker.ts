import { terrainFor } from "@usaf/tactical-v2/terrain";
import { landscape } from "@usaf/tactical-v2/geography/landscape";
import { renderSatellite, resolution } from "./raster";

self.onmessage = ({ data: { seed, valley, legacy, version } }) => {
  const model = valley ? "F-35A" : "F-117";
  const field = legacy ? terrainFor(seed, model) : landscape(seed, model, version);
  const pixels = new Uint8ClampedArray(4 * resolution * resolution);
  renderSatellite(field, seed, valley, resolution, pixels);
  self.postMessage(pixels, { transfer: [pixels.buffer] });
};
