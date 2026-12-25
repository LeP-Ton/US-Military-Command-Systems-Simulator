import { syncEventSequenceFromRun } from "../../../tactical/src/domain/factories";
import type { RunState } from "../../../tactical/src/domain/types";

export const RUN_SAVE_KEY = "f117-tactical-command-system-v2:run:v1";
const rules = "contours-1";

export function saveRunProgress(state: RunState) {
  try {
    localStorage.setItem(RUN_SAVE_KEY, JSON.stringify({ rules, state }));
  } catch {
    // 隐私模式下仍允许继续本局。
  }
}

export function loadRunProgress(): RunState | undefined {
  try {
    const payload = JSON.parse(localStorage.getItem(RUN_SAVE_KEY) ?? "null");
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
