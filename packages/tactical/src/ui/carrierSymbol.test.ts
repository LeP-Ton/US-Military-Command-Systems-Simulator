import { expect, it } from "vitest";
import { carrierLabel } from "./carrierSymbol";

const view = { offsetX: 0, offsetY: 0, width: 800, height: 800, scale: .8 };

it("舰名优先放在外海，避开返航飞机与航点", () => {
  expect(carrierLabel(120, 400, 60, view, [])).toEqual({ x: 34, y: 400 });
  const plane = { x: 40, y: 375, width: 48, height: 48 };
  expect(carrierLabel(120, 400, 60, view, [plane])).toEqual({ x: 90, y: 366 });
  const waypoint = { x: 90, y: 360, width: 20, height: 20 };
  expect(carrierLabel(120, 400, 60, view, [plane, waypoint])).toEqual({ x: 90, y: 434 });
});

it("放大平移后按可见范围布局，窄屏标签不越过海图边缘", () => {
  const wide = { ...view, width: 920, offsetX: 60 };
  expect(carrierLabel(128, 400, 102, wide, [])).toEqual({ x: 77, y: 366 });
  const zoom = { ...view, offsetX: -300, offsetY: -100, width: 360, height: 360 };
  expect(carrierLabel(240, 200, 110, zoom, [])).toBeUndefined();
  expect(carrierLabel(320, 122, 110, zoom, [])).toEqual({ x: 310, y: 156 });
});
