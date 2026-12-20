import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createMission } from "../../domain/factories";
import { DebriefWorkspace } from "./DebriefWorkspace";

vi.mock("../TacticalMapStage", () => ({
  TacticalMapStage: ({ readOnly, showBelief, overlay }: {
    readOnly: boolean; showBelief: boolean; overlay: { selectedAircraftId: string };
  }) => <div>{readOnly ? "只读" : "可编辑"} · {showBelief ? "全景" : "任务"} · {overlay.selectedAircraftId}</div>,
}));

afterEach(cleanup);

it("逐机复盘保留全景选择，地图只读且不改写快照", () => {
  const mission = createMission("FLEET-DEBRIEF");
  const saved = JSON.stringify(mission);
  const close = vi.fn();
  const renderFrame = (id: string) => <DebriefWorkspace
    debrief={{ nodeId: "A-01", completedAt: 100, intelAccessTier: 0, mission }}
    overlay={{ selectedAircraftId: id, aircraftLabel: "F-35A", baseLabel: "回收基地",
      aircraft: [{ id, active: true, state: mission.aircraft }],
      bases: [{ id: "base", available: true, label: "回收基地", area: mission.extractionArea }],
      targets: [{ ...mission.target, label: "S1 · 0/2" }] }}
    picker={<button>当前飞机 {id}</button>} mapSelection={null} onMapSelectionChange={vi.fn()} onClose={close}
  />;
  const { rerender } = render(renderFrame("A-01"));
  expect(screen.getByText("只读 · 任务 · A-01")).toBeInTheDocument();
  expect(screen.getByText("S1 · 0/2")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "切换全景复盘" }));
  rerender(renderFrame("A-02"));
  expect(screen.getByText("只读 · 全景 · A-02")).toBeInTheDocument();
  expect(screen.getByText("当前飞机 A-02")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "返回任务网络" }));
  expect(close).toHaveBeenCalledOnce();
  expect(JSON.stringify(mission)).toEqual(saved);
});
