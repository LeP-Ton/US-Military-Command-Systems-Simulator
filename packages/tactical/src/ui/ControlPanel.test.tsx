import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMission } from "../domain/factories";
import { ControlPanel, MissionControlHeader, ObjectivePanel } from "./ControlPanel";

afterEach(cleanup);

describe("共用任务控制标题", () => {
  it.each([
    ["PLANNING", "等待航线确认"],
    ["RUNNING", "航电系统在线"],
    ["SUCCESS", "任务目标达成"],
    ["FAILED", "任务终止"],
  ] as const)("%s 显示对应的状态灯和提示，保留任务名称", (status, message) => {
    render(<MissionControlHeader missionType="INTEL" status={status} />);
    expect(screen.getByRole("heading", { name: "情报行动" })).toBeInTheDocument();
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent(message);
    expect(line.firstElementChild).toHaveClass("status-dot", `status-${status.toLowerCase()}`);
  });
});

describe("机群目标标定", () => {
  it("按当前飞机显示武器状态，分别展示目标耐久和已摧毁状态", () => {
    const mission = createMission("FLEET-OBJECTIVES");
    mission.aircraft.payloadRemaining = 0;
    render(<ObjectivePanel mission={mission} targets={[
      { id: "S1", title: "信号站", position: { x: 400, y: 500 }, total: 2, remaining: 1 },
      { id: "S2", title: "中继站", position: { x: 700, y: 650 }, total: 3, remaining: 0 },
    ]} />);
    expect(screen.getByText("1/2")).toBeInTheDocument();
    expect(screen.getByText(/剩余耐久 1\/2 · 500 u/)).toBeInTheDocument();
    expect(screen.getByText("已摧毁")).toBeInTheDocument();
    expect(screen.getByText("已投放")).toBeInTheDocument();
    expect(screen.getByText("距回收基地")).toBeInTheDocument();
  });
});

describe("ControlPanel 航点操作", () => {
  it("规划页面以当前任务名为标题，状态单独显示", () => {
    const mission = createMission("PLANNING-PAGE-COPY");
    render(
      <ControlPanel
        mission={mission}
        missionType="SEAD"
        selectedIndex={null}
        onSelect={vi.fn()}
        dispatch={vi.fn()}
        onOpenCampaign={vi.fn()}
        onReturnCampaign={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { name: "防空压制" })).toBeInTheDocument();
    expect(screen.getByText("等待航线确认")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "返回任务网络" })).toHaveClass("primary-button", "return-network-button");
    expect(screen.queryByRole("button", { name: "结束任务" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重置航线" })).not.toBeInTheDocument();
    expect(screen.getByText("指挥掩体")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /航点序列/ })).toHaveTextContent("0 个");
    expect(screen.getByRole("button", { name: /INS X 0100 \/ Y 0100/ })).toBeInTheDocument();
  });

  it("执行期间只有一个返回任务网络入口，点击后立即退出", () => {
    const dispatch = vi.fn();
    const onReturnCampaign = vi.fn();
    const mission = createMission("END-MISSION");
    mission.status = "RUNNING";
    render(<ControlPanel mission={mission} missionType="INTEL" selectedIndex={null} onSelect={vi.fn()} dispatch={dispatch}
      onOpenCampaign={vi.fn()} onReturnCampaign={onReturnCampaign} />);
    expect(screen.getByRole("heading", { name: "情报行动" })).toBeInTheDocument();
    expect(screen.getByText("航电系统在线")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "结束任务" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重置航线" })).not.toBeInTheDocument();
    const returnButton = screen.getByRole("button", { name: "返回任务网络" });
    expect(returnButton).toHaveClass("primary-button", "return-network-button");
    expect(returnButton).not.toHaveClass("danger-button");
    fireEvent.click(returnButton);
    expect(dispatch).toHaveBeenCalledWith({ type: "RETURN_CAMPAIGN" });
    expect(onReturnCampaign).toHaveBeenCalledOnce();
  });

  it("飞机运行中禁用航点排序和删除按钮", () => {
    const mission = createMission("RUNNING-WAYPOINT-CONTROLS");
    mission.status = "RUNNING";
    mission.route.waypoints.push({
      id: "test-waypoint",
      kind: "NAVIGATION",
      position: { x: 300, y: 700 },
      status: "PENDING",
    });

    render(
      <ControlPanel
        mission={mission}
        selectedIndex={1}
        onSelect={vi.fn()}
        dispatch={vi.fn()}
        onOpenCampaign={vi.fn()}
        onReturnCampaign={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "上移" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "下移" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "删除" })).toBeDisabled();
    expect(screen.queryByText("◆")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /天气预报/ })).toHaveAttribute("aria-expanded", "false");
  });

  it("执行中允许删除当前目标之后的航点", () => {
    const mission = createMission("RUNNING-FUTURE-WAYPOINT-CONTROLS");
    mission.status = "RUNNING";
    mission.route.waypoints.push({
      id: "current-waypoint",
      kind: "NAVIGATION",
      position: { x: 300, y: 700 },
      status: "PENDING",
    });
    mission.route.waypoints.push({
      id: "future-waypoint",
      kind: "NAVIGATION",
      position: { x: 500, y: 500 },
      status: "PENDING",
    });
    const dispatch = vi.fn();

    render(
      <ControlPanel
        mission={mission}
        selectedIndex={2}
        onSelect={vi.fn()}
        dispatch={dispatch}
        onOpenCampaign={vi.fn()}
        onReturnCampaign={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "REMOVE_WAYPOINT", index: 2 });
  });
});
