import { describe, expect, it } from "vitest";
import { terrainFor, type HeightField } from "@usaf/tactical-v2/terrain";
import { renderSatellite } from "./satellite";

function raster(field: HeightField, seed: string, valley: boolean, size = 128) {
  const pixels = new Uint8ClampedArray(size * size * 4);
  renderSatellite(field, seed, valley, size, pixels);
  return pixels;
}

describe("第三代卫星底图", () => {
  it.each(["F-117", "F-35A"] as const)("%s 相同种子跨缓存逐像素复现，纹理独立于高程", model => {
    const field = terrainFor("ATLAS", model);
    const valley = model === "F-35A";
    const original = raster(field, "ATLAS", valley);
    for (let i = 0; i < 8; i++) terrainFor("other-" + i, model);
    const restored = terrainFor("ATLAS", model);
    expect(restored).not.toBe(field);
    expect(original).toEqual(raster(restored, "ATLAS", valley));
    expect(original).not.toEqual(raster(field, "NEW", valley));
    expect(original.every((value, i) => i % 4 !== 3 || value === 255)).toBe(true);
  });

  it("河道与模拟地表逐行的最低点一致", () => {
    const field = terrainFor("ATLAS", "F-35A");
    const size = 500;
    const pixels = raster(field, "ATLAS", true, size);
    for (let row = 0; row < size; row++) {
      let lowest = 0;
      for (let col = 1; col < size; col++) {
        if (field.elevation(col * 2, row * 2) < field.elevation(lowest * 2, row * 2)) lowest = col;
      }
      const offset = (row * size + lowest) * 4;
      expect(pixels[offset + 2]).toBeGreaterThan(pixels[offset] + 25);
    }
  });

  it("滨海材质跨缓存复现，浅水过渡不改变内陆像素", () => {
    const seed = "ATLAS", size = 500;
    const base = { elevation: () => 15 };
    const coastal = () => raster({ ...base, shore: () => 400 }, seed, false, size);
    const pixels = coastal(), restored = coastal();
    expect(pixels.every((v, i) => v === restored[i])).toBe(true);
    const inland = raster(base, seed, false, size);
    for (let j = 0; j < size; j += 17) {
      const row = j * size * 4;
      expect(pixels[row + 198 * 4 + 1]).toBeGreaterThan(pixels[row + 1]);
      expect(pixels.slice(row + 210 * 4, row + 220 * 4)).toEqual(inland.slice(row + 210 * 4, row + 220 * 4));
    }
  });
});
