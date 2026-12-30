import { describe, expect, it } from "vitest";
import { missionTerrain } from "../domain/terrain";
import { landscape } from "../geography/landscape";
import { contourDetail, contourRows, contourSizes } from "./contourRaster";

describe("二代地域等高线", () => {
  it("全图、局部和近景的图幅随倍率切换", () => {
    expect([1, 1.79, 1.8, 3, 3.69, 3.7, 6].map(z => contourSizes[contourDetail(z)]))
      .toEqual([1280, 1280, 2560, 2560, 2560, 3840, 3840]);
  });

  it("沙漠首关的干沟和常年干流分开表示，主河道沿公里地表的河心着色", () => {
    const seed = "DUNE:C0-0-M01";
    const field = landscape(seed, "F-35A");
    expect(missionTerrain({ seed, elapsedMs: 0 }, "F-35A")).toBe(field);
    expect(field.region?.perennialStreams).toBe(false);
    const size = contourSizes[0];
    const pixels = new Uint8ClampedArray(size * size * 4);
    const rows = contourRows(field, 0, pixels);
    const before = field.elevation(461, 215);
    while (!rows.next().done) { /* 测试中按顺序完成全部行 */ }
    for (let y = 0; y < size; y += 13) {
      const { x } = field.water!.channel((y + .5) * 1000 / size);
      const i = (y * size + Math.floor(x * size / 1000)) * 4;
      expect(pixels[i + 2]).toBeGreaterThan(96);
      expect(pixels[i + 2]).toBeGreaterThan(pixels[i + 1]);
      expect(pixels[i + 3]).toBe(255);
    }
    expect(field.elevation(461, 215)).toBe(before);
  });
});
