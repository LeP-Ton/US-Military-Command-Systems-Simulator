import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSimulationSpeed } from "../game/useSimulationSpeed";
import { I18nProvider } from "../i18n/I18n";
import { TerminalTopbar } from "./TerminalTopbar";

function TestBar({ running }: { running: boolean }) {
  const simulation = useSimulationSpeed();
  return <I18nProvider initialLanguage="zh">
    <TerminalTopbar title="测试" subtitle="" mark={null} seedInput="" onSeedInput={vi.fn()}
      onInitialize={vi.fn()} volume={0} onVolume={vi.fn()} simulation={running ? simulation : undefined} />
  </I18nProvider>;
}

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("公共模拟倍速", () => {
  it("开发模式仅执行时显示倍速，初始及重新加载均为一倍", () => {
    vi.stubEnv("DEV", true);
    const { rerender, unmount } = render(<TestBar running={false} />);
    expect(screen.queryByLabelText("模拟速度")).toBeNull();
    rerender(<TestBar running />);
    const trigger = screen.getByRole("button", { name: "模拟速度" });
    expect(trigger).toHaveTextContent("1×");
    fireEvent.click(trigger);
    const options = screen.getAllByRole("button", { name: /×$/ });
    expect(options.map((item) => item.textContent)).toEqual(["1×", "4×", "8×", "16×", "32×"]);
    expect(options[0]).toHaveFocus();
    fireEvent.keyDown(options[0], { key: "ArrowDown" });
    expect(options[1]).toHaveFocus();
    fireEvent.click(options[2]);
    expect(trigger).toHaveTextContent("8×");
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(screen.getByRole("button", { name: "8×", pressed: true })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();
    render(<TestBar running />);
    expect(screen.getByLabelText("模拟速度")).toHaveTextContent("1×");
  });

  it("生产模式不显示控件，时钟始终为一倍", () => {
    vi.stubEnv("DEV", false);
    render(<TestBar running />);
    expect(screen.queryByLabelText("模拟速度")).toBeNull();
    const { result } = renderHook(useSimulationSpeed);
    act(() => result.current.setSpeed(32));
    expect(result.current.speed).toBe(1);
  });
});
