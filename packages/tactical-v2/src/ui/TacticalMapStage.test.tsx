import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditionContext, type SatelliteLayer } from "../edition";
import { createRun } from "../game/gameReducer";
import type { MapElementSelection } from "../../../tactical/src/ui/mapSelection";
import * as camera from "./mapCamera";
import { TacticalMapStage } from "./TacticalMapStage";

// 在真实三代入口条件下检查视角请求，跳过像素绘制和后台底图生成。
const satellite: SatelliteLayer = {
  refine: () => () => {},
  map: () => document.createElement("canvas"),
  lightAt: () => false,
  drawBase: vi.fn(),
  draw: () => [],
  shadowStyle: {
    masked: [40, 211, 246, 58], uncertainFill: "#809baf0c", stripe: "#c1def440",
    stripeSpacing: 15, maskedRoute: "#52e7ff", uncertainRoute: "#afcde2",
  },
};
const mission = createRun("ATLAS").currentMission!;
const locate = vi.fn();
const scroll = vi.fn();

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  HTMLCanvasElement.prototype.scrollIntoView = scroll;
  const useCamera = camera.useMapCamera;
  vi.spyOn(camera, "useMapCamera").mockImplementation((...args) => ({ ...useCamera(...args), locate }));
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLCanvasElement.prototype, "scrollIntoView");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function stage(selection: MapElementSelection | null, current = mission) {
  return <EditionContext.Provider value={{ generation: 3, satellite }}>
    <div data-compact>
      <TacticalMapStage variant="MISSION" mission={current} showBelief={false} selectedIndex={null}
        onSelect={vi.fn()} dispatch={vi.fn()} mapSelection={selection} onMapSelectionChange={vi.fn()} />
    </div>
  </EditionContext.Provider>;
}

it("卫星图选站按报告位置定位，换图与任务刷新不重复滚动", () => {
  const report = { ...mission.radarIntel[0], estimatedPosition: { x: 120, y: 830 }, estimatedRange: undefined };
  const current = { ...mission, radarIntel: [report] };
  const { rerender } = render(stage(null, current));
  const radar = { kind: "RADAR", id: report.radarId } as const;
  rerender(stage(radar, current));
  expect(locate).toHaveBeenCalledWith({ x: .12, y: .83 });
  fireEvent.click(screen.getByRole("button", { name: "等高线" }));
  rerender(stage({ ...radar }, { ...current }));
  expect(locate).toHaveBeenCalledTimes(1);
  expect(scroll).toHaveBeenCalledTimes(1);
  rerender(stage({ kind: "AIRCRAFT" }, current));
  expect(locate).toHaveBeenLastCalledWith({ x: .1, y: .9 });
  expect(scroll).toHaveBeenCalledTimes(2);
});

it("跟随只在出动后主动开启，还原全图退出跟随", () => {
  const { rerender } = render(stage(null));
  expect(screen.queryByRole("button", { name: /跟随/ })).toBeNull();
  rerender(stage(null, { ...mission, status: "RUNNING" }));
  const button = screen.getByRole("button", { name: "跟随 F-117" });
  expect(button.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(button);
  expect(locate).toHaveBeenCalledWith({ x: .1, y: .9 }, true);
  fireEvent.click(screen.getByRole("button", { name: "还原全图" }));
  expect(button.getAttribute("aria-pressed")).toBe("false");
});
