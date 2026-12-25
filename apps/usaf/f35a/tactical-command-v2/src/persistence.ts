import { hasTotalIntel, syncMissionEvents } from "@usaf/tactical";
import { frameIds, type State } from "./game";

// 第二代没有一代旧档迁移路径，防止旧战场套用河谷规则。
export function restoreCampaign(value: unknown): State | undefined {
  const state = value as State;
  if (state?.rules !== "valley-1" || !Array.isArray(state.completed) || !Array.isArray(state.failed)
    || !state.debriefs || typeof state.seed !== "string") return;
  const op = state.operation;
  if (op) {
    if (op.frames?.length !== frameIds.length || !op.battlefield?.seed || !op.positions?.length) return;
    syncMissionEvents(op.battlefield);
  }
  return { ...state, fullView: !!op && hasTotalIntel(op.intelTier) && state.fullView };
}
