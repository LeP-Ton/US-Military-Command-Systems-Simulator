import { describe, expect, it } from "vitest";
import { focusPoint, fullMap, reframe } from "./mapCamera";

describe("二、三代地图视口", () => {
  it("滚轮对准的地图坐标保持不动，倍率限制在 1～6 倍", () => {
    const point = { x: .24, y: .57 };
    const near = reframe(fullMap, 13, point);
    expect(near.zoom).toBe(6);
    expect(near.x + point.x / near.zoom).toBeCloseTo(point.x);
    expect(near.y + point.y / near.zoom).toBeCloseTo(point.y);
    expect(reframe(near, .01, point)).toEqual(fullMap);
  });

  it("捏合同时平移时保留两指中点对应的位置，拖至四角不会越界", () => {
    const from = { x: .5, y: .5 }, to = { x: .3, y: .7 };
    const view = reframe(fullMap, 2.5, from, to);
    expect(view.x + to.x / view.zoom).toBeCloseTo(.5);
    expect(view.y + to.y / view.zoom).toBeCloseTo(.5);
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      const dragged = reframe(view, 2, from, { x: 5 * x, y: 5 * y });
      expect(dragged.x).toBe(x > 0 ? 0 : .5);
      expect(dragged.y).toBe(y > 0 ? 0 : .5);
    }
  });
});

describe("二、三代地图元素定位", () => {
  it("视野外目标在当前倍率下居中，边角位置只平移到地图边界", () => {
    const view = reframe(fullMap, 6);
    const home = focusPoint(view, { x: .1, y: .9 });
    expect(home.zoom).toBe(6);
    expect(home.x + .5 / home.zoom).toBeCloseTo(.1);
    expect(home.y + .5 / home.zoom).toBeCloseTo(.9);
    expect(focusPoint(view, { x: .01, y: .999 })).toEqual({ x: 0, y: 1 - 1 / 6, zoom: 6 });
    expect(focusPoint(view, { x: 1.1, y: -.05 })).toEqual({ x: 1 - 1 / 6, y: 0, zoom: 6 });
  });

  it("视野内点选不动，全图不放大，仅主动跟随时持续居中", () => {
    const view = reframe(fullMap, 3.2);
    const point = { x: .54, y: .53 };
    expect(focusPoint(fullMap, point, true)).toBe(fullMap);
    expect(focusPoint(view, point)).toBe(view);
    const tracked = focusPoint(view, point, true);
    expect(tracked.x + .5 / tracked.zoom).toBeCloseTo(point.x);
    expect(focusPoint(tracked, point, true)).toBe(tracked);
  });
});
