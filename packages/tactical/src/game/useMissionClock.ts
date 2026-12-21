import { useEffect, useLayoutEffect, useRef } from "react";
import { simulationStepSeconds } from "../config/gameConfig";
import { createFixedStepClock } from "./fixedStepClock";
import { useSimulationSpeed } from "./useSimulationSpeed";

// 调度与篇章状态解耦，切换飞机或编辑航线不会重新启动时钟。
export function useMissionClock(running: boolean, advance: (seconds: number, steps: number) => void) {
  const simulation = useSimulationSpeed();
  const { speed } = simulation;
  const latest = useRef({ advance, speed });
  useLayoutEffect(() => { latest.current = { advance, speed }; }, [advance, speed]);
  useEffect(() => {
    if (!running) return;
    const countSteps = createFixedStepClock(performance.now());
    let frame: number;
    const update = (now: number) => {
      const steps = countSteps(now, latest.current.speed);
      if (steps > 0) latest.current.advance(simulationStepSeconds, steps);
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [running]);
  return simulation;
}

export function useCampaignSave<T>(state: T, save: (value: T) => void) {
  const latest = useRef({ state, save });
  useLayoutEffect(() => { latest.current = { state, save }; }, [state, save]);
  useEffect(() => {
    let lastSaved: T | undefined;
    const flush = () => {
      const current = latest.current;
      if (lastSaved === current.state) return;
      try {
        current.save(current.state);
        lastSaved = current.state;
      } catch {
        // 存储不可用时仍允许继续游戏。
      }
    };
    const timer = window.setInterval(flush, 1000);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      flush();
      window.clearInterval(timer);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, []);
}
