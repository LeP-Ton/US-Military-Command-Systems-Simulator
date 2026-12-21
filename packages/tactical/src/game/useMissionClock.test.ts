import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFixedStepClock } from "./fixedStepClock";
import { useMissionClock } from "./useMissionClock";
import { simulationRates } from "./useSimulationSpeed";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("公共固定步长时钟", () => {
  it.each([10, 20, 30, 60, 75, 120, 144, 240])("%i 帧下每模拟秒始终有 60 步", (fps) => {
    const start = 12345.678;
    for (const speed of simulationRates) {
      const countSteps = createFixedStepClock(start);
      let steps = 0;
      for (let frame = 1; frame <= fps * 60; frame++) {
        steps += countSteps(start + frame * 1000 / fps, speed);
        if (frame % fps === 0) expect(steps).toBe(frame / fps * 60 * speed);
      }
    }
  });

  it("保留不规则帧之间的余量，忽略重复与倒退时间戳，限制休眠后的补算", () => {
    const countSteps = createFixedStepClock(0);
    const frames = [8, 16, 16, 12, 17, 40, 101, 225, 999, 1000];
    expect(frames.map((now) => countSteps(now, 1))).toEqual([0, 0, 0, 0, 1, 1, 4, 7, 46, 1]);
    expect(countSteps(61000, 1)).toBe(60);
    expect(countSteps(61050, 1)).toBe(3);
  });

  it("切换回调或倍率保留余量，结束任务后清除旧时钟", () => {
    vi.stubEnv("DEV", true);
    let now = 0;
    let frame: FrameRequestCallback | undefined;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frame = callback;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => { frame = undefined; });
    const renderAt = (ms: number) => {
      now = ms;
      frame!(ms);
    };
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender, unmount } = renderHook(
      ({ running, advance }) => useMissionClock(running, advance),
      { initialProps: { running: true, advance: first } },
    );
    renderAt(10);
    expect(first).not.toHaveBeenCalled();
    rerender({ running: true, advance: second });
    act(() => result.current.setSpeed(4));
    renderAt(20);
    expect(second).toHaveBeenCalledWith(1 / 60, 3);
    renderAt(24);
    expect(second).toHaveBeenCalledTimes(1);
    rerender({ running: false, advance: second });
    expect(frame).toBeUndefined();
    now = 2000;
    rerender({ running: true, advance: second });
    renderAt(2001);
    expect(second).toHaveBeenCalledTimes(1);
    renderAt(2005);
    expect(second).toHaveBeenLastCalledWith(1 / 60, 1);
    unmount();
    expect(frame).toBeUndefined();
  });
});
