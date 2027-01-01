import { hasTotalIntel, syncMissionEvents } from "@usaf/tactical";
import { deckIds, frameIds, type FrameId, type State } from "./game";

// 第二代没有一代旧档迁移路径，防止旧战场套用河谷规则。
export function restoreCampaign(value: unknown, carrier = false): State | undefined {
  const state = value as State;
  if (state?.rules !== (carrier ? "coast-1" : "valley-1") || !Array.isArray(state.completed) || !Array.isArray(state.failed)
    || !state.debriefs || typeof state.seed !== "string") return;
  const op = state.operation;
  // 旧河谷档每关固定满编，保留当时的任务和复盘，从下一次成功结算开始继承。
  const ids: readonly FrameId[] = carrier ? deckIds : frameIds;
  const roster = state.roster === undefined && !carrier ? ids : state.roster;
  if (!Array.isArray(roster) || roster.length < 1 || roster.length > frameIds.length) return;
  const ordered = ids.filter(id => roster.includes(id));
  if (roster.some((id, i) => id !== ordered[i])) return;
  if (op) {
    if (!Array.isArray(op.frames) || op.frames.length !== roster.length
      || op.frames.some((frame, i) => frame?.id !== roster[i]) || !op.battlefield?.seed || !op.positions?.length) return;
    syncMissionEvents(op.battlefield);
  }
  return { ...state, roster, fullView: !!op && hasTotalIntel(op.intelTier) && state.fullView };
}
