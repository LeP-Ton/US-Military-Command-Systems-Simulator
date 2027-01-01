import { describe, expect, it } from "vitest";
import { createRun, gameReducer } from "../../../tactical-v2/src/game/gameReducer";
import { flightCommand, type FlightCommand } from "../../../tactical-v2/src/game/useGameController";
import { acceptedPoint, occupied, proposalId } from "../../../tactical-v2/src/game/advisorLeg";
import { assess, secondsToWaypoint } from "./adviceState";
import { entryPoint, reviewRoute, type Situation } from "./recommend";
import { failureReview, record, type Note } from "./briefing";
import type { ThreatStage, Vector2 } from "../../../tactical/src/domain/types";

function recommend(field: Situation, stage: ThreatStage, previous?: Vector2) {
  return reviewRoute(field, stage, false, previous).candidate;
}

function scenario() {
  let state = createRun("ATLAS");
  for (const position of [{ x: 150, y: 500 }, { x: 850, y: 500 }]) {
    state = gameReducer(state, { type: "ADD_WAYPOINT", position });
  }
  state = gameReducer(state, { type: "START" });
  const field = state.currentMission!;
  field.engagement.stage = "TRACKED";
  field.weather = [];
  field.target.position = { x: 150, y: 500 };
  field.extractionArea = { x: 800, y: 450, width: 100, height: 100 };
  field.radarIntel = [{
    radarId: "TEST", level: "PROBABLE", radarType: "ACQUISITION",
    estimatedPosition: { x: 500, y: 500 }, positionErrorRadius: 50, estimatedRange: 140,
  }];
  return { state, field };
}

describe("三代 F-117 航线建议", () => {
  it("只读公开报告，真实站点和敌方内部信息不参与决策", () => {
    const { field } = scenario();
    for (const key of ["radars", "radarContacts", "beliefMap", "commander"]) {
      Object.defineProperty(field, key, { get() { throw Error("越权读取 " + key); } });
    }
    const route = structuredClone(field.route);
    expect(recommend(field, "UNDETECTED").kind).toBe("insert");
    expect(recommend(field, "SUSPECTED").kind).toBe("insert");
    expect(recommend(field, "TRACKED").kind).toBe("insert");
    expect(recommend(field, "LOCKED")).toEqual(recommend(field, "LOCKED"));
    expect(recommend(field, "MISSILE_INBOUND").kind).toBe("insert");
    expect(field.route).toEqual(route);
    field.radarIntel[0].estimatedRange = undefined;
    expect(recommend(field, "LOCKED").kind).toBe("keep");
    field.radarIntel = [];
    expect(recommend(field, "TRACKED").kind).toBe("keep");
  });

  it("保留靠穿越航段完成的打击和撤离，检查航程和最后一个航点", () => {
    const { field } = scenario();
    field.target.position = { x: 500, y: 500 };
    expect(recommend(field, "TRACKED").kind).toBe("keep");
    field.target.destroyed = true;
    field.extractionArea.x = 450;
    expect(recommend(field, "TRACKED").kind).toBe("keep");
    field.extractionArea.x = 800;
    field.aircraft.fuelRemaining = 50;
    expect(recommend(field, "TRACKED").kind).toBe("fuel");
    field.aircraft.fuelRemaining = 2000;
    field.route.activeWaypointIndex = 2;
    expect(recommend(field, "TRACKED").kind).toBe("locked");
  });

  it("只在三代采纳一次，原目标、撤离点、当前航点和模拟状态保持不变", () => {
    const { state, field } = scenario();
    const advice = recommend(field, "TRACKED");
    if (advice.kind !== "insert") throw Error("未生成可验证的建议");
    const action: FlightCommand = { type: "INSERT_AFTER_ACTIVE", expected: field, position: advice.point };
    expect(flightCommand(state, action, 2)).toBe(state);
    const next = flightCommand(state, action, 3);
    const updated = next.currentMission!;
    const points = updated.route.waypoints;
    expect(points[2].position).toEqual(advice.point);
    expect([points[0], points[1], points[3]]).toEqual(field.route.waypoints);
    expect(updated.route.activeWaypointIndex).toBe(1);
    expect(updated.aircraft).toBe(field.aircraft);
    expect(updated.engagement).toBe(field.engagement);
    expect(updated.elapsedMs).toBe(field.elapsedMs);
    expect(flightCommand(next, action, 3)).toBe(next);
  });

  it("手工改线、过点、告警变化、航程不足、任务结束或过期均撤销旧指令", () => {
    const { state, field } = scenario();
    const action: FlightCommand = { type: "INSERT_AFTER_ACTIVE", expected: field, position: { x: 500, y: 640 } };
    const changed = gameReducer(state, { type: "MOVE_WAYPOINT", index: 2, position: { x: 825, y: 515 } });
    const ended = gameReducer(state, { type: "RETURN_CAMPAIGN" });
    for (const invalid of [changed, ended,
      { ...state, currentMission: { ...field, elapsedMs: 5001 } },
      { ...state, currentMission: { ...field, route: { ...field.route, activeWaypointIndex: 2 } } },
      { ...state, currentMission: { ...field, engagement: { ...field.engagement, stage: "UNDETECTED" as const } } },
      { ...state, currentMission: { ...field, aircraft: { ...field.aircraft, fuelRemaining: 1 } } },
    ]) expect(flightCommand(invalid, action, 3)).toBe(invalid);
  });
});

describe("辅助指挥的生效提示、撤离和稳定性", () => {
  it("用当前游戏速度估计生效时间，来袭倒计时不足和临近过点时不提供采纳按钮", () => {
    const { field } = scenario();
    field.aircraft.position = { x: 150, y: 540 };
    field.aircraft.speed = 2;
    expect(secondsToWaypoint(field)).toBe(17.5);
    field.engagement = { stage: "MISSILE_INBOUND", trackProgress: 100, missileTimeRemainingSeconds: 7 };
    const late = assess(field, "A");
    expect(late.advice.kind).toBe("late");
    field.elapsedMs = 2500;
    field.engagement.missileTimeRemainingSeconds = 4.5;
    expect(assess(field, "A", late.state).advice.kind).toBe("late");
    field.aircraft.position.y = 503;
    expect(assess(field, "A", late.state).advice.kind).toBe("changing");
  });

  it("候选稳定一秒后才展示，告警刷新不重置同点，改线和过期不沿用旧建议", () => {
    const { field } = scenario();
    field.aircraft.speed = 3.6;
    let frame = assess(field, "A");
    expect(frame.advice.kind).toBe("checking");
    field.elapsedMs = 999;
    frame = assess(field, "A", frame.state);
    expect(frame.advice.kind).toBe("checking");
    field.elapsedMs = 1000;
    frame = assess(field, "A", frame.state);
    expect(frame.advice.kind).toBe("insert");
    field.engagement.stage = "LOCKED";
    field.elapsedMs = 1300;
    frame = assess(field, "A", frame.state);
    expect(frame.advice.kind).toBe("insert");
    expect(assess(field, "B", frame.state).advice.kind).toBe("expired");
    field.engagement.stage = "SUSPECTED";
    field.elapsedMs = 4000;
    frame = assess(field, "A", frame.state);
    expect(frame.held).toBe(true);
    expect(frame.advice.kind).toBe("insert");
    field.elapsedMs = 7000;
    frame = assess(field, "A", frame.state);
    // 近期告警过期后，公开覆盖仍支持同一方案。失去报告后才撤销。
    expect(frame.held).toBe(false);
    expect(frame.advice.kind).toBe("insert");
    field.radarIntel = [];
    field.elapsedMs = 10000;
    frame = assess(field, "A", frame.state);
    expect(frame.advice.kind).toBe("expired");
    field.elapsedMs = 12100;
    expect(assess(field, "A", frame.state).advice.kind).toBe("keep");
  });

  it("命中时重新研判，撤离只保留有限绕行，航程不足不能复用上个候选", () => {
    const { field } = scenario();
    field.aircraft.speed = 3.6;
    const start = assess(field, "A");
    field.elapsedMs = 1500;
    const shown = assess(field, "A", start.state);
    expect(shown.advice.kind).toBe("insert");
    field.target.destroyed = true;
    const review = assess(field, "A", shown.state);
    expect(review.advice.kind).not.toBe("insert");
    const exit = recommend(field, "TRACKED");
    if (exit.kind !== "insert") throw Error("小幅绕行仍应可用");
    expect(exit.extra).toBeLessThan(700 * .05);
    field.aircraft.fuelRemaining = 100;
    expect(recommend(field, "TRACKED", exit.point).kind).toBe("fuel");
  });

  it("按首次入区截断水平、垂直和斜线路径，不为提前完成的任务加点", () => {
    const { field } = scenario();
    const area = field.extractionArea;
    expect(entryPoint({ x: 150, y: 500 }, { x: 850, y: 500 }, area)).toEqual({ x: 800, y: 500 });
    expect(entryPoint({ x: 850, y: 800 }, { x: 850, y: 200 }, area)).toEqual({ x: 850, y: 550 });
    expect(entryPoint({ x: 750, y: 400 }, { x: 850, y: 500 }, area)).toEqual({ x: 800, y: 450 });
    expect(entryPoint({ x: 150, y: 400 }, { x: 850, y: 400 }, area)).toBeUndefined();
    field.target.destroyed = true;
    field.extractionArea = { x: 80, y: 630, width: 100, height: 100 };
    expect(recommend(field, "TRACKED").kind).toBe("locked");
  });
});

describe("主动研判与失败复盘", () => {
  it("规划状态可以在起点后采纳，飞行中拒绝修改当前航段", () => {
    const { state, field } = scenario();
    field.status = "PLANNING";
    field.engagement.stage = "UNDETECTED";
    field.radarIntel[0].estimatedPosition = { x: 125, y: 700 };
    const frame = assess(field, "A");
    expect(frame.state.review.legs).toHaveLength(2);
    const plan = frame.advice;
    if (plan.kind !== "insert") throw Error("预期起飞前生成航线建议");
    expect(plan.after).toBe(0);
    const cmd: FlightCommand = { type: "INSERT_AFTER_ACTIVE", expected: field, after: 0, position: plan.point };
    expect(flightCommand(state, cmd, 2)).toBe(state);
    const updated = flightCommand(state, cmd, 3).currentMission!;
    expect(updated.route.waypoints[1].position).toEqual(plan.point);
    expect(updated.route.waypoints.slice(2)).toEqual(field.route.waypoints.slice(1));
    expect(updated.status).toBe("PLANNING");
    field.status = "RUNNING";
    expect(flightCommand(state, cmd, 3)).toBe(state);
  });

  it("远段只预览，进入下一段后重新检查并稳定一秒再开放采纳", () => {
    const { state, field } = scenario();
    field.route.waypoints.splice(1, 0, { id: "mid", kind: "NAVIGATION", position: { x: 135, y: 600 }, status: "PENDING" });
    const review = reviewRoute(field, "UNDETECTED", false);
    expect(review.legs.map(l => l.index)).toEqual([1, 2, 3]);
    expect(review.focus?.index).toBe(3);
    const plan = review.candidate;
    if (plan.kind !== "insert") throw Error("预期远段建议");
    expect(plan.after).toBe(2);
    field.aircraft.speed = 3.6;
    const far = assess(field, "before");
    expect(far.advice.kind).toBe("preview");
    const cmd: FlightCommand = { type: "INSERT_AFTER_ACTIVE", expected: field, after: plan.after, position: plan.point };
    expect(flightCommand(state, cmd, 3)).toBe(state);
    field.route.activeWaypointIndex = 2;
    field.elapsedMs = 10000;
    const near = assess(field, "near", far.state);
    expect(near.advice.kind).not.toBe("insert");
    field.elapsedMs += 1100;
    const refreshed = assess(field, "near", near.state);
    expect(refreshed.advice.kind).toBe("insert");
    const next = flightCommand(state, cmd, 3);
    expect(next.currentMission!.route.waypoints[3].position).toEqual(plan.point);
    expect(next.currentMission!.route.waypoints.slice(0, 3)).toEqual(field.route.waypoints.slice(0, 3));
  });

  it("新增点两侧不再叠加，读档不丢失标记，手动移动后恢复研判", () => {
    const { state, field } = scenario();
    const advice = recommend(field, "TRACKED");
    if (advice.kind !== "insert") throw Error("需要有效候选");
    const next = flightCommand(state, { type: "INSERT_AFTER_ACTIVE", expected: field, position: advice.point }, 3);
    const saved = JSON.parse(JSON.stringify(next)) as typeof next;
    const restored = saved.currentMission!;
    expect(acceptedPoint(restored.route, 2)).toBe(true);
    expect(occupied(restored.route, 1)).toBe(true);
    expect(occupied(restored.route, 2)).toBe(true);
    expect(reviewRoute(restored, "TRACKED", false).legs).toHaveLength(3);
    expect(recommend(restored, "TRACKED").kind).not.toBe("insert");
    const cmd: FlightCommand = { type: "INSERT_AFTER_ACTIVE", expected: restored, position: advice.point };
    expect(flightCommand(saved, cmd, 3)).toBe(saved);
    restored.route.activeWaypointIndex = 2;
    expect(flightCommand(saved, cmd, 3)).toBe(saved);
    const moved = gameReducer(saved, { type: "MOVE_WAYPOINT", index: 3, position: { x: 845, y: 520 } });
    expect(occupied(moved.currentMission!.route, 2)).toBe(false);
  });

  it("拒绝仅针对同一方案，序号变化不重新出现，其他候选和风险仍可显示", () => {
    const { field } = scenario();
    const plan = recommend(field, "TRACKED");
    if (plan.kind !== "insert") throw Error("需要有效候选");
    const key = proposalId(field.route, 1, plan.point);
    const rejected = new Set([key]);
    const review = assess(field, "leg", undefined, rejected).state.review;
    expect(review.candidate.kind).not.toBe("insert");
    expect(review.focus?.sites).toBeGreaterThan(0);
    field.route.waypoints.splice(1, 0, { ...field.route.waypoints[1], id: "new" });
    field.route.activeWaypointIndex = 2;
    expect(proposalId(field.route, 2, plan.point)).toBe(key);
    expect(assess(field, "leg2", undefined, rejected).state.review.candidate.kind).not.toBe("insert");
    expect(assess(field, "leg2").state.review.candidate.kind).toBe("insert");
    field.route.waypoints[3].position.x += 1;
    expect(proposalId(field.route, 2, plan.point)).not.toBe(key);
  });

  it("检查打击、撤离的先后顺序和剩余航程，缺少报告时显示未知", () => {
    const { field } = scenario();
    field.radarIntel = [];
    const check = () => reviewRoute(field, "UNDETECTED", true);
    expect(check().issue).toBeUndefined();
    expect(check().focus?.risk).toBe("unknown");
    field.target.position = { x: 600, y: 100 };
    expect(check().issue).toBe("target");
    field.target.position = { x: 600, y: 500 };
    field.extractionArea.x = 300;
    expect(check().issue).toBe("exit");
    field.extractionArea.x = 800;
    expect(check().issue).toBeUndefined();
    field.aircraft.fuelRemaining = 10;
    expect(check().issue).toBe("range");
  });

  it("按任务结算原因复盘，不采用接触事件，记录去重并保留最近 48 条", () => {
    const { field } = scenario();
    for (const reason of ["AIRCRAFT_DESTROYED", "FUEL_EXHAUSTED", "MISSED_EXTRACTION", "TARGET_NOT_DESTROYED"]) {
      const event = { id: "id", missionId: "m", timestamp: 500, data: { reason } };
      expect(failureReview([{ ...event, type: "RADAR_CONTACT" }]).cause).toBe("failure");
      expect(failureReview([{ ...event, type: "MISSION_FAILED" }]).cause).toBe(reason);
    }
    expect(failureReview(field.events).cause).toBe("failure");
    let notes: Note[] = [];
    for (let i = 1; i <= 60; i++) notes = record(notes, { time: i, label: "ahead", leg: i });
    expect(notes.length).toBe(48);
    expect(record(notes, { time: 61, label: "ahead", leg: 60 })).toBe(notes);
  });
});
