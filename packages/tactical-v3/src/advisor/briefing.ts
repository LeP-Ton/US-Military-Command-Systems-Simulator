import type { MissionSession, ThreatStage } from "../../../tactical/src/domain/types";
import type { Leg } from "./recommend";

export const labels = {
  planning: ["航前检查", "Preflight"],
  ahead: ["航线前瞻", "Route outlook"],
  failed: ["失败复盘", "Failure review"],
  success: ["已撤离", "Extracted"],
  high: ["高风险", "High"],
  medium: ["中风险", "Moderate"],
  low: ["低风险", "Low"],
  unknown: ["情报不足", "Unknown"],
  range: ["预计航程不足，缩短航线后再核对。", "Range shortfall. Shorten the route."],
  target: ["航线未经过目标区，请补充目标航点。", "Route misses target. Add a waypoint in the target area."],
  exit: ["打击后未进入撤离区，请补充撤离航点。", "No exit after attack. Add an extraction waypoint."],
  clear: ["未穿越已报告覆盖区", "Outside reported coverage"],
  limited: ["覆盖范围不明，无法排除风险", "Coverage unknown. Risk unresolved"],
  cover: ["部分路段预计有遮蔽", "Partial cover likely"],
  open: ["未见可靠遮蔽", "No reliable cover"],
  slow: ["天气减速", "Weather delay"],
  route: ["航段评估", "Legs"],
  log: ["研判记录", "Log"],
  proposal: ["有改航方案", "Detour available"],
  blocked: ["来袭前无法改航", "Too late to divert"],
  alert: ["告警持续，当前航段锁定。", "Threat active. Current leg locked."],
  start: ["起点", "Start"],
  empty: ["添加航点后检查目标、撤离和沿途风险。", "Add waypoints to check objectives, extraction and risk."],
  noRisk: ["当前报告未显示明显绕行收益。", "No clear detour benefit in current reports."],
  firstLeg: ["首段起飞后锁定，重试时请在确认航线前检查首段风险。", "The first leg locks at launch. Review it before confirming on retry."],
  futureOnly: ["此方案仅改变后续航段，当前风险仍在。", "Only later legs change. Current risk remains."],
  check: ["请复核航线", "Check route"],
  retry: ["重试前复核该航段和前一航点。", "Check this leg and its entry waypoint before retrying."],
  AIRCRAFT_DESTROYED: ["飞机被击落", "Aircraft lost"],
  FUEL_EXHAUSTED: ["燃油耗尽", "Fuel exhausted"],
  MISSED_EXTRACTION: ["未完成撤离", "Extraction missed"],
  TARGET_NOT_DESTROYED: ["目标未摧毁", "Target intact"],
  failure: ["任务未完成", "Mission incomplete"],
  afterHit: ["已摧毁目标", "Target destroyed"],
  noHit: ["目标尚未摧毁", "Target intact"],
  accepted: ["采纳改航", "Applied detour"],
  deferred: ["暂缓建议", "Deferred"],
  rejected: ["拒绝方案", "Rejected"],
  executing: ["执行改航", "Executing detour"],
  preview: ["远段预览", "Outlook"],
} as const;

export type Label = keyof typeof labels;
export const wp = (i: number) => "WP-" + String(i).padStart(2, "0");
export function legName(index: number, zh: boolean) {
  return (index === 1 ? labels.start[zh ? 0 : 1] : wp(index - 1)) + " → " + wp(index);
}
export function evidence(leg: Leg, zh: boolean) {
  const t = (key: Label) => labels[key][zh ? 0 : 1];
  const coverage = leg.sites
    ? [zh ? leg.sites + " 部雷达估计覆盖" : leg.sites + " reported radar zones", t(leg.cover ? "cover" : "open")]
    : [t(leg.risk === "unknown" ? "limited" : "clear")];
  if (leg.slow) coverage.push(t("slow"));
  return coverage.join(" · ");
}

// 只读玩家结算的原因，不引用敌方接触、命中特征或未获授权的报告。
export function failureReview(events: MissionSession["events"]): { cause: Label; retry: Label } {
  const event = [...events].reverse().find(e => e.type === "MISSION_FAILED");
  switch (event?.data.reason) {
    case "AIRCRAFT_DESTROYED": return { cause: "AIRCRAFT_DESTROYED", retry: "retry" };
    case "FUEL_EXHAUSTED": return { cause: "FUEL_EXHAUSTED", retry: "range" };
    case "MISSED_EXTRACTION": return { cause: "MISSED_EXTRACTION", retry: "exit" };
    case "TARGET_NOT_DESTROYED": return { cause: "TARGET_NOT_DESTROYED", retry: "target" };
    default: return { cause: "failure", retry: "retry" };
  }
}

export interface Note {
  time: number;
  label?: Label;
  leg?: number;
  threat?: ThreatStage;
  risk?: Leg["risk"];
}

// 记录语义而非渲染文案，切换语言时不重复写入。避免每次天气复查都刷屏。
export function record(notes: Note[], note: Note) {
  const last = notes[0];
  if (last && last.label === note.label && last.leg === note.leg &&
    last.threat === note.threat && last.risk === note.risk) return notes;
  return [note, ...notes.slice(0, 47)];
}
