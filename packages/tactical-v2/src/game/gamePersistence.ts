import { syncEventSequenceFromRun } from "../../../tactical/src/domain/factories";
import type { RunState } from "../../../tactical/src/domain/types";

export const runPrefix = (generation: 2 | 3) => "f117-tactical-command-system-v" + generation;
const runKey = (generation: 2 | 3) => runPrefix(generation) + ":run:v1";
export const RUN_SAVE_KEY = runKey(2);
const rules = "contours-1";

export function saveRunProgress(state: RunState, generation: 2 | 3 = 2) {
  try {
    localStorage.setItem(runKey(generation), JSON.stringify({ rules, state }));
  } catch {
    // 隐私模式下仍允许继续本局。
  }
}

export function loadRunProgress(generation: 2 | 3 = 2): RunState | undefined {
  try {
    const payload = JSON.parse(localStorage.getItem(runKey(generation)) ?? "null");
    if (payload?.rules !== rules) return;
    const state: RunState = payload.state;
    if (!state.currentMission?.route || !state.currentMission.aircraft || !state.campaign?.nodes?.length
      || !state.missionDebriefs || !state.enemyState || typeof state.seed !== "string") return;
    syncEventSequenceFromRun(state);
    return state;
  } catch {
    return;
  }
}
