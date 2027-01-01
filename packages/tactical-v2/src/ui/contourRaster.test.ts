import { describe, expect, it } from "vitest";
import { missionTerrain } from "../domain/terrain";
import { coastalProfile } from "../geography/coast";
import { landscape } from "../geography/landscape";
import { contourDetail, contourRows, contourSizes } from "./contourRaster";
import { contourRelief, heightPalette, heightRows, lineInk, stride } from "./contourRelief";

describe("二代地域等高线", () => {
  it("全图、局部和近景的图幅随倍率切换", () => {
    expect([1, 1.79, 1.8, 3, 3.69, 3.7, 6].map(z => contourSizes[contourDetail(z)]))
      .toEqual([1280, 1280, 2560, 2560, 2560, 3840, 3840]);
  });

  it("同一色带由冷青低地过渡到灰绿高地，底色亮度随高程单调上升", () => {
    const color = heightPalette();
    const low = color(8), mid = color(20), high = color(42);
    expect(low.b).toBeGreaterThan(low.g);
    expect(mid.g).toBeGreaterThan(mid.b);
    expect(high.r / high.g).toBeGreaterThan(mid.r / mid.g);
    const luminance = ({ r, g, b }: typeof low) => .213 * r + .715 * g + .072 * b;
    for (let h = 0; h < 60; h += .5) {
      expect(luminance(color(h + .5))).toBeGreaterThanOrEqual(luminance(color(h)));
    }
  });

  it("西北坡受光，东南坡背光，平地不产生晕渲或整片等高线", () => {
    const field = { elevation: (x: number, y: number) => Math.max(10, 40 - .1 * Math.abs(x + y - 1000)) };
    const rows = contourRelief(field, 2);
    let result = rows.next();
    while (!result.done) result = rows.next();
    const { heights, shade } = result.value;
    const nw = 400 * stride + 400, se = 600 * stride + 600;
    expect(heights[nw]).toBeCloseTo(heights[se]);
    expect(shade[nw]).toBeGreaterThan(0);
    expect(shade[se]).toBeLessThan(0);
    expect(shade[0]).toBe(0);
    expect(lineInk(10.56, 0, 2.64, 0)).toBe(0);
    expect(field.elevation(500, 500)).toBe(40);
  });

  it("三档图幅插值保持斜坡和格网方向，边缘不越界", () => {
    const plane = Float32Array.from({ length: stride ** 2 }, (_, i) => i % stride + 2 * Math.floor(i / stride));
    for (const size of contourSizes) {
      const row = heightRows(plane, size);
      const x = size / 4, y = size / 2;
      expect(row(y)[x]).toBeCloseTo((x + 2 * y + 1.5) * 1000 / size, 3);
      expect(row(0)[0]).toBeGreaterThanOrEqual(0);
      expect(row(size - 1)[size - 1]).toBeLessThanOrEqual(3000);
    }
  });

  it("主线强于辅线，陡坡淡出辅线，像素级小圈受到抑制", () => {
    for (const gap of [2.64, 1.32, .66]) {
      const lines = [4, 2, 1, .5].map(k => lineInk(k * gap, gap / 30, gap, 0));
      expect(lines[3]).toBeGreaterThan(0);
      expect(lines[0]).toBeGreaterThan(lines[1]);
      expect(lines[1]).toBeGreaterThan(lines[2]);
      expect(lines[2]).toBeGreaterThan(lines[3]);
      expect(lineInk(4 * gap, gap, gap, 0)).toBe(1);
      expect(lineInk(2 * gap, gap, gap, 0)).toBe(0);
      expect(lineInk(4 * gap, .1, gap, .25)).toBe(0);
    }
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

  it("斜岸按最近岸段渐变，海湾中的浅水不随水平距离拉长", () => {
    const shore = (y: number) => 300 + Math.max(-90, Math.min(90, y - 500));
    const profile = coastalProfile(shore);
    expect(coastalProfile(shore)).toBe(profile);
    expect(profile(500).distance(260)).toBeCloseTo(40 / Math.SQRT2);
    expect(profile(500.25).distance(300.25)).toBe(0);
    expect(profile(500.25).normal).toBeCloseTo(1 / Math.SQRT2);
    expect(profile(0).distance(210)).toBe(0);
    expect(profile(1000).distance(390)).toBe(0);
  });

  it("海面沿用湖泊色系，岸线在半像素两侧连续过渡，内陆保持原色", () => {
    const size = contourSizes[0], step = 1000 / size;
    const pixels = new Uint8ClampedArray(size * size * 4);
    const field = { elevation: () => 8, shore: () => step * 400 };
    for (const _ of contourRows(field, 0, pixels)) { /* 完成全图 */ }
    const blue = (i: number) => pixels[(size * 500 + i) * 4 + 2];
    expect(blue(10)).toBeLessThan(blue(395));
    expect(blue(395)).toBeLessThan(blue(399));
    expect(blue(400)).toBeGreaterThan(blue(401));
    expect(blue(401)).toBe(heightPalette()(8).b);
  });
});
