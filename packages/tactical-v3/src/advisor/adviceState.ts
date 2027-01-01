import { gameConfig } from "../../../tactical/src/config/gameConfig";
import { distanceBetween } from "../../../tactical/src/domain/missionRules";
import type { MissionSession } from "../../../tactical/src/domain/types";
import { reviewRoute, type Review, type Advice, type Situation } from "./recommend";

type Input = Situation & {
  status: MissionSession["status"];
  aircraft: Pick<MissionSession["aircraft"], "position" | "speed" | "fuelRemaining">;
  engagement: Pick<MissionSession["engagement"], "stage" | "missileTimeRemainingSeconds">;
};

export type DisplayAdvice = Advice | { kind: "preview"; plan: Extract<Advice, { kind: "insert" }> } | { kind: "checking" | "late" | "changing" | "expired" };
export interface AdviceState {
  rejected?: ReadonlySet<string>;
  leg: string;
  lastAlert: number;
  sample: string;
  review: Review;
  since: number;
  expiredUntil: number;
}

export function secondsToWaypoint(field: Pick<Input, "aircraft" | "route">) {
  const wp = field.route.waypoints[field.route.activeWaypointIndex];
  if (!wp || field.aircraft.speed <= 0) return undefined;
  // 自动驾驶进入到达半径就切换航段，后续天气仍可能改变实际到达时间。
  const remaining = distanceBetween(field.aircraft.position, wp.position) - gameConfig.aircraft.waypointArrivalRadius;
  return Math.max(0, remaining) / field.aircraft.speed;
}

export function secondsUntil(field: Pick<Input, "aircraft" | "route">, after: number) {
  let eta = secondsToWaypoint(field);
  const { activeWaypointIndex, waypoints } = field.route;
  if (eta !== undefined) {
    for (let i = activeWaypointIndex; i < after; i++) {
      eta += distanceBetween(waypoints[i].position, waypoints[i + 1].position) / field.aircraft.speed;
    }
  }
  return eta;
}

// 只在告警、航线、任务阶段或天气复查窗口改变时重算候选。面板与配对模拟共用此状态转换。
export function assess(field: Input, routeKey: string, previous?: AdviceState, rejected?: ReadonlySet<string>) {
  const { engagement, elapsedMs: now } = field;
  const planning = field.status === "PLANNING";
  const leg = routeKey + "/" + field.status + "/" + field.target.destroyed;
  const old = previous?.leg === leg && previous.rejected === rejected ? previous : undefined;
  const live = engagement.stage !== "UNDETECTED" && engagement.stage !== "SUSPECTED";
  const lastAlert = live ? Math.floor(now / 1000) : old?.lastAlert ?? -10;
  const held = !live && now < (lastAlert + 6) * 1000;
  const stage = held ? "TRACKED" : engagement.stage;
  const sample = stage + "/" + Math.floor(now / 5000);
  const prior = old?.review.candidate.kind === "insert" ? old.review.candidate : undefined;
  const review = old?.sample === sample ? old.review : reviewRoute(field, stage, planning, prior?.point, rejected);
  const { candidate } = review;
  const same = prior && candidate.kind === "insert" &&
    prior.after === candidate.after && prior.point.x === candidate.point.x && prior.point.y === candidate.point.y;
  const since = old && (same || candidate === old.review.candidate) ? old.since : now;
  const expiredUntil = previous?.review.candidate.kind === "insert" && !same && now - previous.since >= 1000
    ? now + 2000 : previous?.expiredUntil ?? 0;
  const state: AdviceState = old && old.lastAlert === lastAlert && old.sample === sample
    ? old : { leg, lastAlert, sample, review, since, expiredUntil, rejected };
  const eta = candidate.kind === "insert" && !planning ? secondsUntil(field, candidate.after) : undefined;
  let advice: DisplayAdvice = candidate;
  // 远段不承诺生效时刻。过点会更换 leg，必须重新计算并通过稳定期。
  if (candidate.kind === "insert" && candidate.after > (planning ? 0 : field.route.activeWaypointIndex)) {
    advice = { kind: "preview", plan: candidate };
  } else if (!planning && candidate.kind === "insert") {
    const countdown = engagement.missileTimeRemainingSeconds;
    if (eta === undefined || eta <= 2) advice = { kind: "changing" };
    else if (engagement.stage === "MISSILE_INBOUND" && countdown != null && eta >= countdown) {
      advice = { kind: "late" };
    } else if (now - since < 1000) advice = { kind: "checking" };
  }
  if (now < expiredUntil && (advice.kind === "quiet" || advice.kind === "keep" || advice.kind === "checking")) {
    advice = { kind: "expired" };
  }
  return { state, advice, held, eta };
}
