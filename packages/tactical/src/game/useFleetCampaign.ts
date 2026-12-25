import { saveVersion, supportsSaveVersion } from "./saveVersion";
import { useState, type Dispatch, type SetStateAction } from "react";
import { useCampaignSave, useMissionClock } from "./useMissionClock";

export function useFleetCampaign<T>(key: string, fresh: () => T, restore: (state: unknown, version: number) => T | undefined) {
  const [state, setState] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (supportsSaveVersion(saved?.version)) return restore(saved.state, saved.version) ?? fresh();
    } catch {
      // 旧版本或不可读存档，从初始战役进入。
    }
    return fresh();
  });
  useCampaignSave(state, (current) => localStorage.setItem(key, JSON.stringify({ version: saveVersion, state: current })));
  return [state, setState] as const;
}

export function useBattleClock<T>(running: boolean, setState: Dispatch<SetStateAction<T>>, tick: (state: T, dt: number) => T) {
  return useMissionClock(running, (dt, steps) => {
    setState((current) => {
      let next = current;
      for (let i = 0; i < steps; i++) {
        const stepped = tick(next, dt);
        if (stepped === next) break;
        next = stepped;
      }
      return next;
    });
  });
}
