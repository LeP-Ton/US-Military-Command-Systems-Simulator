import { useState } from "react";

export const simulationRates = [1, 4, 8, 16, 32] as const;

// 倍速只属于当前页面，不进入战役、存档和复盘。生产环境始终使用一倍速。
export function useSimulationSpeed() {
  const [speed, setSpeed] = useState(1);
  return { speed: import.meta.env.DEV ? speed : 1, setSpeed };
}

export type SimulationSpeed = ReturnType<typeof useSimulationSpeed>;
