import { createFlightPlan, createSortie, gameConfig, getIntelAccessTier, hasTotalIntel, missionEffectKey, missionPreview, missionTypes, prepareAirMission, stageTypes } from "@usaf/tactical";
import { describe, expect, it } from "vitest";
import {
  available, confirmRoutes, dispatchableFrames, editRoute, endMission, enemyFor, fleetAlarm, frameIds, freshCampaign, hasRoute, home, missionSeed, model, objectiveView,
  networkFor, planFor, prepare, previewOperation, tick,
} from "./game";
import { restoreCampaign } from "./persistence";
import type { FrameId, MissionId, State } from "./game";

// 测试脚本扮演玩家，只在地图上添加航点。
function plot(state: State, id: FrameId, target: { point: { x: number; y: number } }) {
  return editRoute(state, id, { type: "ADD_WAYPOINT", position: target.point });
}

function planRoutes(state: State, id: MissionId, ids: readonly FrameId[]) {
  let next = prepare(state, id);
  if (next.operation?.mission !== id) return next;
  const targets = objectiveView(next.operation);
  for (const [index, frameId] of ids.entries()) {
    next = plot(next, frameId, targets[index % targets.length]);
  }
  return next;
}

function launchPlanned(state: State, id: MissionId, ids: readonly FrameId[] = ["A-01", "A-02"]) {
  return confirmRoutes(planRoutes(state, id, ids));
}

// 测试脚本只调整每机的首个航点，同一拍返航的飞机统一确认。
function settle(initial: State): State {
  let state = initial;
  for (let i = 0; i < 14000 && state.operation; i += 1) {
    state = tick(state, 0.25);
    const op = state.operation;
    if (!op) break;
    const ready = op.frames.filter((frame) => frame.phase === "ready" && frame.sorties > 0);
    if (!ready.length) continue;
    const needed = objectiveView(op).flatMap(({ id, point }) => {
      const inbound = op.frames.filter((item) => {
        const position = item.flight?.route.waypoints[1].position;
        return item.phase === "outbound" && position?.x === point.x && position.y === point.y;
      }).length;
      return Array.from({ length: op.integrity[id] - inbound }, () => point);
    });
    for (const [index, frame] of ready.entries()) {
      const position = needed[index];
      if (position) {
        state = editRoute(state, frame.id, hasRoute(frame)
          ? { type: "MOVE_WAYPOINT", index: 1, position } : { type: "ADD_WAYPOINT", position });
      } else if (hasRoute(frame)) {
        state = editRoute(state, frame.id, { type: "REMOVE_WAYPOINT", index: 1 });
      }
    }
    if (needed.length) state = confirmRoutes(state);
  }
  expect(state.operation).toBeNull();
  return state;
}

describe("F-35A 机队战役", () => {
  it("在空或等待返航时结束任务立即退出，不结算成功或保留运行中的存档", () => {
    const planned = planRoutes(freshCampaign(), "survey", frameIds);
    expect(endMission(planned)).toBe(planned);
    const active = confirmRoutes(planned);
    active.operation!.integrity = { S1: 0, S2: 0 };
    const ended = endMission(active);
    expect(ended).toMatchObject({ operation: null, result: null, completed: [], failed: ["survey"] });
    expect(tick(ended)).toBe(ended);
    expect(endMission(ended)).toBe(ended);
    const restored = restoreCampaign(JSON.parse(JSON.stringify(ended)), 2)!;
    expect(restored.operation).toBeNull();
    expect(available(restored, "survey")).toBe(true);
    expect(available(restored, "turnaround")).toBe(true);
    expect(prepare(restored, "survey").operation?.frames.every((frame) => !frame.flight && !hasRoute(frame))).toBe(true);
  });

  it("单机逐次确认航线，完成多耐久目标后回收并只结算一次任务影响", () => {
    const initial = launchPlanned(freshCampaign(), "survey", ["A-01"]);
    // 隔离防空损失，确保四轮都在检验同一架飞机的耐久结算。
    initial.operation!.battlefield.radars = [];
    const state = settle(initial);
    expect(state.debriefs.survey?.frames.slice(1).every((frame) => frame.sorties === 0)).toBe(true);
    expect(state.debriefs.survey?.frames[0]).toMatchObject({ phase: "ready", sorties: 4 });
    expect(state.result).toMatchObject({ success: true, recoveries: 4, losses: 0 });
    expect(getIntelAccessTier(networkFor(state))).toBe(1);
    expect(available(state, "survey")).toBe(false);
    expect(initial.operation?.frames[0].sorties).toBe(1);
  });

  it("双机各自保留上轮航线，回收后直接手动派遣完成首关", () => {
    let state = launchPlanned(freshCampaign(), "survey");
    // 双机都需要安全回收才能核对返航后的完整草稿。
    state.operation!.battlefield.radars = [];
    const routes = state.operation!.frames.map(planFor);
    // 两轮按模拟时间限制等待，避免步长改变后提前结束验证。
    const maxSteps = 750 * gameConfig.loop.stepsPerSecond;
    for (let i = 0; i < maxSteps && state.operation?.frames.some((frame) => frame.flight); i++) state = tick(state);
    expect(state.operation?.recoveries).toBe(2);
    expect(state.operation?.integrity).toEqual({ S1: 1, S2: 1 });
    expect(state.operation!.frames.map(planFor)).toEqual(routes);
    expect(dispatchableFrames(state.operation!).map(({ id }) => id)).toEqual(["A-01", "A-02"]);
    state = confirmRoutes(state);
    expect(state.operation!.frames.map(({ sorties }) => sorties)).toEqual([2, 2, 0, 0]);
    expect(confirmRoutes(state)).toBe(state);
    for (let i = 0; i < maxSteps && state.operation; i += 1) state = tick(state);
    expect(state.result).toMatchObject({ success: true, recoveries: 4, losses: 0 });
  });

  it("多架飞机可飞同一条航线，不按耐久或在途数量改派", () => {
    let state = prepare(freshCampaign(), "survey");
    for (const id of frameIds) state = plot(state, id, objectiveView(state.operation!)[1]);
    const routes = state.operation!.frames.map(planFor);
    const active = confirmRoutes(state);
    expect(active.operation!.frames.map((frame) => frame.flight?.route)).toEqual(routes);
    expect(active.operation!.frames.every((frame) => !("target" in frame))).toBe(true);
  });

  it("两次情报任务开启全景，压制和打击影响终局战场，完整战役能够结算", () => {
    // 固定可由测试脚本通关的种子，全程启用真实雷达和终局增援。
    const first = settle(launchPlanned(freshCampaign("PARITY-56"), "survey", frameIds));
    const defense = settle(launchPlanned(first, "service", frameIds));
    expect(getIntelAccessTier(networkFor(defense))).toBe(1);
    expect(enemyFor(defense).radarCoverageModifier).toBeCloseTo(0.9);
    const intel = settle(launchPlanned(defense, "fusion", frameIds));
    expect(getIntelAccessTier(networkFor(intel))).toBe(2);
    expect(intel.fullView).toBe(true);
    expect(prepare({ ...intel, fullView: false }, "final").fullView).toBe(true);
    const final = launchPlanned(intel, "final", frameIds);
    expect(final.operation?.battlefield.radarScanRateModifier).toBe(1);
    expect(final.operation?.battlefield.radars.some((r) => r.id === "FINAL-GUARD")).toBe(true);
    const victory = settle(final);
    expect(victory.completed).toEqual(["survey", "service", "fusion", "final"]);
    expect(victory.result?.snapshot).toBeUndefined();
    const restored = restoreCampaign(JSON.parse(JSON.stringify(victory)), 2)!;
    expect(Object.keys(restored.debriefs)).toEqual(victory.completed);
    expect(restored.debriefs.survey?.intelTier).toBe(0);
    expect(restored.debriefs.final?.intelTier).toBe(2);
    expect(restored.debriefs.survey?.frames).toEqual(first.debriefs.survey?.frames);
    expect(restored.debriefs.final?.battlefield.events.at(-1)?.type).toBe("MISSION_SUCCESS");
  });

  it("失败不生效，改选后仅改变敌方扫描", () => {
    const initial = freshCampaign("SHIELD-10");
    expect(networkFor(initial).nodes).toHaveLength(7);
    expect(launchPlanned(initial, "service")).toBe(initial);
    const lost = launchPlanned(initial, "survey", frameIds);
    lost.operation!.frames = lost.operation!.frames.map((frame) => ({ ...frame, phase: "lost", flight: undefined }));
    const failed = tick(lost);
    expect(getIntelAccessTier(networkFor(failed))).toBe(0);
    expect(enemyFor(failed)).toEqual(enemyFor(initial));
    const strike = settle(launchPlanned(failed, "turnaround", frameIds));
    expect(networkFor(strike).nodes[0].status).toBe("EXPIRED");
    expect(enemyFor(strike).radarScanRateModifier).toBeCloseTo(0.9);
    expect(launchPlanned(strike, "survey")).toBe(strike);
  });

  it("返航后持续待命，刷新不自动起飞，确认航线只启动一次", () => {
    const active = tick(launchPlanned(freshCampaign(), "survey", ["A-01"]));
    expect(active.operation!.frames[0].flight?.aircraft.speed).toBe(4.5);
    // 本用例要求飞机安全返航，避免与雷达相遇的时机影响待命指令验证。
    active.operation!.battlefield.radars = [];
    let state = active;
    for (let i = 0; i < 3000 && state.operation?.recoveries === 0; i++) state = tick(state, 0.25);
    state = restoreCampaign(JSON.parse(JSON.stringify(state)), 2)!;
    for (let i = 0; i < 100; i++) state = tick(state, 0.25);
    const frame = state.operation!.frames[0];
    expect(frame).toMatchObject({ phase: "ready", sorties: 1 });
    expect(frame).not.toHaveProperty("remaining");
    expect(frame).not.toHaveProperty("queuedAt");
    expect(frame).not.toHaveProperty("target");
    expect(planFor(frame)).toEqual(active.operation!.frames[0].flight!.route);
    expect(frame.lastRoute?.activeWaypointIndex).toBe(3);
    expect(planFor(frame).activeWaypointIndex).toBe(1);
    const next = confirmRoutes(state);
    expect(next.operation!.frames[0]).toMatchObject({ phase: "outbound", sorties: 2 });
    expect(next.operation!.frames[0].flight).toMatchObject({ route: planFor(frame), attackedTargetIds: [], aircraft: { payloadRemaining: 2 }, elapsedMs: 0 });
    expect(confirmRoutes(next)).toBe(next);
  });

  it("保留飞行中调整的航点，旧档可恢复，改画和清空后刷新不回填旧航线", () => {
    let state = prepare(freshCampaign(), "survey");
    state = plot(state, "A-01", { point: { x: 200, y: 730 } });
    state = plot(state, "A-01", { point: { x: 260, y: 710 } });
    state = editRoute(confirmRoutes(state), "A-01", { type: "MOVE_WAYPOINT", index: 2, position: { x: 230, y: 680 } });
    state.operation!.battlefield.radars = [];
    const route = state.operation!.frames[0].flight!.route;
    expect(route.waypoints[2].position).toEqual({ x: 230, y: 680 });
    for (let i = 0; i < 800 && !state.operation!.recoveries; i++) state = tick(state, 0.25);
    const frame = state.operation!.frames[0];
    expect(frame.phase).toBe("ready");
    expect(planFor(frame)).toEqual(route);
    expect(frame.lastRoute!.waypoints[2].status).toBe("COMPLETED");
    const reload = (saved: State) => restoreCampaign(JSON.parse(JSON.stringify(saved)), 2)!;
    const legacy = structuredClone(state);
    delete legacy.operation!.frames[0].plannedRoute;
    expect(planFor(reload(legacy).operation!.frames[0])).toEqual(route);
    const moved = reload(editRoute(state, "A-01", { type: "MOVE_WAYPOINT", index: 1, position: { x: 275, y: 700 } }));
    expect(planFor(moved.operation!.frames[0]).waypoints[1].position).toEqual({ x: 275, y: 700 });
    expect(moved.operation!.frames[0].lastRoute).toEqual(frame.lastRoute);
    const remove = (current: State) => editRoute(current, "A-01", { type: "REMOVE_WAYPOINT", index: 1 });
    const restored = reload(remove(remove(moved)));
    expect(hasRoute(restored.operation!.frames[0])).toBe(false);
    expect(confirmRoutes(restored)).toBe(restored);
  });

  it("空航线不可出动，删除最后一个航点只清除当前飞机的航线", () => {
    const empty = prepare(freshCampaign(), "survey");
    expect(confirmRoutes(empty)).toBe(empty);
    expect(empty.operation!.frames.some(hasRoute)).toBe(false);
    expect(planFor(empty.operation!.frames[0]).waypoints.map((wp) => wp.kind)).toEqual(["INSERTION", "RECOVERY"]);
    const planned = planRoutes(freshCampaign(), "survey", ["A-02", "A-04"]);
    const removed = editRoute(planned, "A-02", { type: "REMOVE_WAYPOINT", index: 1 });
    expect(removed.operation!.frames.map(hasRoute)).toEqual([false, false, false, true]);
    const cleared = editRoute(removed, "A-04", { type: "REMOVE_WAYPOINT", index: 1 });
    expect(confirmRoutes(cleared)).toBe(cleared);
  });

  it("航线不经过任何目标也能出动，返航后没有命中和自动补飞", () => {
    const planned = plot(prepare(freshCampaign(), "survey"), "A-03", { point: { x: 250, y: 730 } });
    expect(dispatchableFrames(planned.operation!)).toHaveLength(1);
    let state = confirmRoutes(planned);
    expect(state.operation!.frames[2].flight?.route).toEqual(planned.operation!.frames[2].plannedRoute);
    state.operation!.battlefield.radars = [];
    for (let i = 0; i < 500; i++) state = tick(state, 0.25);
    expect(state.operation!.integrity).toEqual({ S1: 2, S2: 2 });
    expect(state.operation!.frames[2]).toMatchObject({ phase: "ready", sorties: 1 });
  });

  it("航段穿过攻击区即可命中，无需在区内设点，单次出动沿途攻击两个不同目标", () => {
    const [first, second] = objectiveView(previewOperation(freshCampaign(), "survey"));
    const beyond = { x: first.point.x + (first.point.x - home.x) * 0.2, y: first.point.y + (first.point.y - home.y) * 0.2 };
    const planned = plot(prepare(freshCampaign(), "survey"), "A-01", { point: beyond });
    let state = confirmRoutes(plot(planned, "A-01", second));
    state.operation!.battlefield.radars = [];
    for (let i = 0; i < 2200 && !state.operation?.recoveries; i++) state = tick(state, 0.25);
    expect(state.operation!.recoveries).toBe(1);
    expect(state.operation!.integrity).toEqual({ S1: 1, S2: 1 });
    expect(state.operation!.frames[0].parked?.payloadRemaining).toBe(0);
  });

  it("第一枚投放后刷新，返航航段命中另一目标，回收后手动再出动才重置", () => {
    const planning = prepare(freshCampaign(), "survey");
    const op = planning.operation!;
    op.positions = [{ x: 300, y: 900 }, { x: 300, y: 700 }];
    op.battlefield.radars = [];
    const first = plot(planning, "A-01", { point: op.positions[0] });
    let state = confirmRoutes(plot(first, "A-01", { point: { x: 500, y: 500 } }));
    for (let i = 0; i < 300 && state.operation!.integrity.S1 === 2; i++) state = tick(state, 0.25);
    expect(state.operation!.integrity).toEqual({ S1: 1, S2: 2 });
    state = restoreCampaign(JSON.parse(JSON.stringify(state)), 3)!;
    expect(state.operation!.frames[0].flight).toMatchObject({ attackedTargetIds: ["S1"], aircraft: { payloadRemaining: 1 } });
    for (let i = 0; i < 1800 && !state.operation!.recoveries; i++) state = tick(state, 0.25);
    expect(state.operation!.integrity).toEqual({ S1: 1, S2: 1 });
    expect(state.operation!.frames[0]).toMatchObject({ phase: "ready", sorties: 1, parked: { payloadRemaining: 0 } });
    expect(tick(state).operation!.frames[0].flight).toBeUndefined();
    const next = confirmRoutes(state).operation!.frames[0];
    expect(next.flight).toMatchObject({ attackedTargetIds: [], aircraft: { payloadRemaining: 2 } });
  });

  it.each([true, false])("旧主线单弹在空档不补弹，已投放 %s", (fired) => {
    const saved = JSON.parse(JSON.stringify(launchPlanned(freshCampaign(), "survey", ["A-01"])));
    const flight = saved.operation.frames[0].flight;
    delete flight.aircraft.payloadRemaining;
    delete flight.attackedTargetIds;
    flight.fired = fired;
    flight.aircraft.position = saved.operation.positions[0];
    const state = restoreCampaign(saved, 2)!;
    expect(state.operation!.frames[0].flight!.aircraft.payloadRemaining).toBe(fired ? 0 : 1);
    const next = tick(state);
    expect(next.operation!.integrity.S1).toBe(fired ? 2 : 1);
    expect(next.operation!.frames[0].flight!.aircraft.payloadRemaining).toBe(0);
  });

  it("双弹原型丢失历史事件时仅执行剩余指令，连续读档不重复攻击", () => {
    const saved = JSON.parse(JSON.stringify(launchPlanned(freshCampaign(), "survey", ["A-01"])));
    const frame = saved.operation.frames[0];
    delete frame.flight.attackedTargetIds;
    frame.flight.aircraft.payloadRemaining = 1;
    frame.flight.aircraft.position = saved.operation.positions[0];
    frame.target = "S2";
    saved.operation.integrity.S1 = 1;
    saved.operation.battlefield.events = [];
    const state = restoreCampaign(JSON.parse(JSON.stringify(restoreCampaign(saved, 2))), 3)!;
    const first = tick(state);
    expect(first.operation!.integrity).toEqual({ S1: 1, S2: 2 });
    first.operation!.frames[0].flight!.aircraft.position = saved.operation.positions[1];
    const second = tick(first);
    expect(second.operation!.integrity).toEqual({ S1: 1, S2: 1 });
    expect(second.operation!.frames[0].flight!.aircraft.payloadRemaining).toBe(0);
  });

  it("跳过已摧毁的目标，沿航线攻击下一处有效目标", () => {
    const [first, second] = objectiveView(previewOperation(freshCampaign(), "survey"));
    let state = confirmRoutes(plot(plot(prepare(freshCampaign(), "survey"), "A-01", first), "A-01", second));
    state.operation!.integrity.S1 = 0;
    state.operation!.battlefield.radars = [];
    for (let i = 0; i < 2200 && !state.operation?.recoveries; i++) state = tick(state, 0.25);
    expect(state.operation!.integrity).toEqual({ S1: 0, S2: 1 });
  });

  it("刷新后只派遣实际有航线的飞机，保留自定义航点并忽略旧档指定目标", () => {
    const first = editRoute(prepare(freshCampaign(), "survey"), "A-04", { type: "ADD_WAYPOINT", position: { x: 420, y: 730 } });
    const planned = editRoute(first, "A-04", { type: "ADD_WAYPOINT", position: objectiveView(previewOperation(freshCampaign(), "survey"))[1].point });
    const saved = JSON.parse(JSON.stringify(planned));
    saved.operation.frames[3].plan = { route: saved.operation.frames[3].plannedRoute, assignedTarget: "S1" };
    const restored = restoreCampaign(saved, 2)!;
    expect(restored.operation!.frames[3]).not.toHaveProperty("plan");
    const active = confirmRoutes(restored);
    expect(active.operation!.frames.map((frame) => frame.sorties)).toEqual([0, 0, 0, 1]);
    expect(active.operation!.frames[3]).not.toHaveProperty("target");
    expect(active.operation!.frames[3].flight?.route).toEqual(planned.operation!.frames[3].plannedRoute);
    expect(confirmRoutes(active)).toBe(active);
  });

  it("在空时可再次确认全部有航线的待命机，保留战场和既有航班", () => {
    const active = tick(launchPlanned(freshCampaign(), "survey", ["A-01"]), 1);
    expect(confirmRoutes(active)).toBe(active);
    const second = objectiveView(previewOperation(freshCampaign(), "survey"))[1];
    const planned = plot(plot(active, "A-02", second), "A-04", second);
    const next = confirmRoutes(planned);
    expect(next.operation!.frames.map(({ sorties }) => sorties)).toEqual([1, 1, 0, 1]);
    expect(next.operation!.frames[0]).toBe(active.operation!.frames[0]);
    expect(next.operation!.battlefield.radars).toBe(active.operation!.battlefield.radars);
    expect(next.operation!.battlefield.events.at(-1)?.type).toBe("MISSION_STARTED");
    expect(next.operation!.battlefield.elapsedMs).toBe(1000);
    expect(next.operation!.battlefield.events).toContainEqual(active.operation!.battlefield.events[0]);
    expect(confirmRoutes(next)).toBe(next);
    const pending = plot(next, "A-03", second);
    pending.operation!.integrity = { S1: 0, S2: 0 };
    expect(confirmRoutes(pending)).toBe(pending);
  });

  it("旧版待命机的自动直达航点和目标不作为玩家指令", () => {
    const state = prepare(freshCampaign(), "survey");
    const op = state.operation!;
    const route = createFlightPlan(home, objectiveView(previewOperation(freshCampaign(), "survey"))[0].point, home);
    const frames = op.frames.map((frame) => ({ ...frame, plannedRoute: undefined, plan: { objectiveId: "S1", route } }));
    const restored = restoreCampaign({ ...state, operation: { ...op, frames } }, 2)!;
    expect(restored.operation!.frames.some(hasRoute)).toBe(false);
    expect(confirmRoutes(restored).operation?.status).toBe("planning");
  });

  it.each([1, 2])("版本 %i 旧档保留航线与回收次数，忽略旧编组和自动出动指令", (version) => {
    const state = planRoutes(freshCampaign(), "survey", ["A-01"]);
    const legacy = {
      ...state.operation!,
      frames: state.operation!.frames.map((frame) => ({
        ...frame, plan: frame.plannedRoute && { objectiveId: "S1", route: frame.plannedRoute }, plannedRoute: undefined,
        included: frame.id !== "A-01", order: { repeat: true, target: "S2" },
      })),
    };
    const planned = restoreCampaign({ ...state, operation: legacy }, version)!;
    expect(planned.operation!.frames[0]).not.toHaveProperty("included");
    expect(confirmRoutes(planned).operation?.frames.map((frame) => frame.sorties)).toEqual([1, 0, 0, 0]);
    const operation = {
      ...legacy, status: "running", recoveries: 2,
      frames: legacy.frames.map((frame, index) => index > 1 ? frame : {
        ...frame, sorties: 1, phase: index ? "waiting" : "servicing", remaining: index ? 0 : 12, queuedAt: 5,
      }),
      log: [["A-01 已返航，进入整备队列", "A-01 recovered and queued for service"]],
    };
    const resumed = restoreCampaign({ ...state, operation }, version)!;
    expect(resumed.operation!.frames.every((frame) => frame.phase === "ready")).toBe(true);
    expect(resumed.operation).not.toHaveProperty("log");
    const next = tick(resumed).operation!;
    expect(next.recoveries).toBe(2);
    expect(next.frames[0]).toMatchObject({ phase: "ready", sorties: 1 });
    expect(next.frames[0]).not.toHaveProperty("order");
    expect(confirmRoutes(resumed).operation?.frames[0].sorties).toBe(2);
    expect(next.frames[1]).toMatchObject({ phase: "ready", sorties: 1 });
    expect(next.frames[0]).not.toHaveProperty("remaining");
    expect(next.frames[1]).not.toHaveProperty("queuedAt");
    const result = { mission: "survey", recoveries: 2, losses: 0, success: false, snapshot: operation };
    const finished = restoreCampaign({ ...freshCampaign(), result }, version)!;
    expect(finished.result?.snapshot?.frames).toEqual(resumed.operation!.frames);
    expect(tick(finished)).toBe(finished);
  });

  it("两次指挥打击达到共同下限，长机单次命中只扣一点耐久", () => {
    const state = freshCampaign("SHIELD-2");
    state.completed = ["survey", "relay", "fusion", "payload"];
    let final = launchPlanned(state, "final", ["A-01"]);
    expect(final.operation?.battlefield.commanderCoordinationModifier).toBeCloseTo(0.45);
    for (let i = 0; i < 1600 && final.operation?.integrity.F1 === 3; i++) final = tick(final, 0.25);
    expect(final.operation?.integrity.F1).toBe(2);
  });

  it("旧战役的阶段顺序、情报和当前任务可延续，移除旧升级字段", () => {
    const old = { ...freshCampaign(), effectVersion: undefined, completed: ["survey", "fusion"], bays: 2, quality: 100 };
    const resumed = restoreCampaign(old, 2)!;
    expect(available(resumed, "service")).toBe(true);
    expect(available(resumed, "fusion")).toBe(false);
    expect(getIntelAccessTier(networkFor(resumed))).toBe(2);
    expect(resumed).not.toHaveProperty("quality");
    expect(resumed).not.toHaveProperty("bays");
    expect(available(resumed, "final")).toBe(false);
    expect(restoreCampaign(JSON.parse(JSON.stringify(resumed)), 2)?.legacyStages).toEqual(resumed.legacyStages);
  });

  it("沿用单机篇章的阶段与扫描基准，首目标和额外目标均可在中央区外选址", () => {
    const { width, height } = gameConfig.world;
    const [low, high] = gameConfig.mission.targetCoordinateRatio;
    const outsideCentralArea = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const state = freshCampaign("coverage-" + i);
      const { nodes } = networkFor(state);
      expect(nodes.map((node) => node.type)).toEqual(stageTypes.flat());
      for (const node of nodes) {
        const op = previewOperation(node.layer > 1 ? { ...state, completed: ["survey", "service"] } : state, node.id);
        expect(op.battlefield.radarScanRateModifier).toBe(1);
        expect(op.battlefield.target.position).toEqual(op.positions[0]);
        for (const [index, target] of objectiveView(op).entries()) {
          const { x, y } = target.point;
          expect(x).toBeGreaterThanOrEqual(width * 0.1);
          expect(x).toBeLessThanOrEqual(width * 0.9);
          expect(y).toBeGreaterThanOrEqual(height * 0.1);
          expect(y).toBeLessThanOrEqual(height * 0.9);
          if (x < width * low || x > width * high || y < height * low || y > height * high) {
            outsideCentralArea.add(index);
          }
          expect(Math.hypot(x - home.x, y - home.y)).toBeGreaterThanOrEqual(600);
          for (const other of op.positions.slice(0, index)) {
            expect(Math.hypot(target.point.x - other.x, target.point.y - other.y)).toBeGreaterThanOrEqual(150);
          }
          expect(op.battlefield.radars.some((radar) => radar.type === "FIRE_CONTROL" &&
            Math.hypot(radar.position.x - target.point.x, radar.position.y - target.point.y)
              + target.attackRadius + 20 <= radar.range + 1e-6)).toBe(true);
        }
      }
    }
    expect(outsideCentralArea).toEqual(new Set([0, 1, 2]));
  });

  it("以固定机型航程飞到选址区最远角，直飞后仍可回收", () => {
    const planned = prepare(freshCampaign(), "survey");
    const op = planned.operation!;
    const { width, height } = gameConfig.world;
    // 内部坐标的右上角距左下基地最远。隔离防空因素以检验航程。
    op.positions[0] = { x: width * 0.9, y: height * 0.1 };
    op.battlefield.radars = [];
    op.integrity.S2 = 0;
    const [target] = objectiveView(op);
    const directDistance = 2 * Math.hypot(target.point.x - op.origin.x, target.point.y - op.origin.y);
    const withRoute = plot(planned, "A-01", target);
    const draft = createSortie(planFor(withRoute.operation!.frames[0]), model);
    expect(draft.aircraft).toMatchObject({ fuelCapacity: 2600, fuelRemaining: 2600 });
    expect(draft.aircraft.fuelCapacity).toBeGreaterThan(directDistance);
    let airborne = confirmRoutes(withRoute);
    expect(airborne.operation?.frames[0].flight?.aircraft).toEqual(draft.aircraft);

    for (let i = 0; i < 4000 && airborne.operation?.recoveries === 0; i++) airborne = tick(airborne, 0.25);
    expect(airborne.operation?.integrity.S1).toBe(1);
    expect(airborne.operation?.recoveries).toBe(1);
    expect(airborne.operation?.frames[0].parked?.fuelRemaining).toBeGreaterThan(0);
  });

  it("重抽距基地 400 至 600 u 的旧目标，已保存的任务仍按原坐标恢复", () => {
    const campaign = freshCampaign("LIGHTNING");
    campaign.completed = ["survey", "service"];
    const planned = prepare(campaign, "crew");
    const old = prepareAirMission(missionSeed(campaign.seed, "crew"), enemyFor(campaign), 1).positions[0];
    const previousDistance = Math.hypot(old.x - home.x, old.y - home.y);
    expect(previousDistance).toBeGreaterThanOrEqual(400);
    expect(previousDistance).toBeLessThan(600);
    expect(planned.operation!.positions[0]).not.toEqual(old);
    expect(planned.operation!.positions).toEqual(previewOperation(campaign, "crew").positions);
    const saved = JSON.parse(JSON.stringify(planned));
    saved.operation.positions[0] = old;
    saved.operation.battlefield.target.position = old;
    expect(restoreCampaign(saved, 2)?.operation?.positions[0]).toEqual(old);
  });

  it("跨机告警按在空飞机中的最高威胁切换", () => {
    const op = launchPlanned(freshCampaign(), "survey").operation!;
    expect(fleetAlarm(op)).toBeUndefined();
    op.frames[0].flight!.engagement.stage = "LOCKED";
    op.frames[1].flight!.engagement.stage = "MISSILE_INBOUND";
    expect(fleetAlarm(op)).toBe("MISSILE_INBOUND");
    op.frames[1].flight = undefined;
    expect(fleetAlarm(op)).toBe("LOCKED");
    op.frames[0].flight = undefined;
    expect(fleetAlarm(op)).toBeUndefined();
  });

  it("上一版五层战役保留旧坐标和进度，再次保存不跳关", () => {
    const old = prepare(freshCampaign(), "survey");
    const saved = { ...old, effectVersion: 1, operation: { ...old.operation, positions: undefined, origin: undefined } };
    const resumed = restoreCampaign(saved, 2)!;
    expect(networkFor(resumed).nodes).toHaveLength(10);
    expect(resumed.operation?.positions).toEqual([{ x: 530, y: 320 }, { x: 760, y: 640 }]);
    const restored = restoreCampaign(JSON.parse(JSON.stringify(resumed)), 2)!;
    expect(networkFor(restored)).toEqual(networkFor(resumed));
    expect(restored.operation?.positions).toEqual(resumed.operation?.positions);
  });

  it("新战役沿用五类公共任务，只有 A-01 和 A-05 提供情报权限", () => {
    const { nodes } = networkFor(freshCampaign());
    expect(new Set(nodes.map((node) => node.type))).toEqual(new Set(missionTypes));
    expect(nodes.filter((node) => node.type === "INTEL").map((node) => node.code)).toEqual(["A-01", "A-05"]);
  });

  it("锁定任务可按当前权限只读预览，预览不能解锁或启动行动", () => {
    const state = freshCampaign();
    const preview = previewOperation(state, "fusion");
    expect(preview.frames.every((frame) => !hasRoute(frame))).toBe(true);
    expect(state.operation).toBeNull();
    expect(launchPlanned(state, "fusion")).toBe(state);
    state.completed = ["survey"];
    const confirmed = previewOperation(state, "fusion");
    expect(confirmed.battlefield.radars).toEqual(preview.battlefield.radars);
    expect(confirmed.battlefield.radarIntel.every((report) => report.level === "CONFIRMED")).toBe(true);
    expect(launchPlanned(state, "fusion")).toBe(state);
  });

  it("A-01 与 A-05 由同一情报分类按路线选择说明，后续选择不会改写首次战果", () => {
    const initial = freshCampaign();
    const key = (completed: State["completed"], code: string) => {
      const { nodes } = networkFor({ ...initial, completed });
      return missionEffectKey(nodes, nodes.find((node) => node.code === code)!);
    };
    expect(key([], "A-01")).toBe("INTEL_1");
    expect(key([], "A-05")).toBe("INTEL_2_CONDITIONAL");
    expect(key(["survey"], "A-05")).toBe("INTEL_2");
    expect(key(["turnaround"], "A-05")).toBe("INTEL_2_RECOVERY");
    expect(key(["survey", "service", "fusion"], "A-01")).toBe("INTEL_1");
  });

  it("跳过 A-01 后完成 A-05 只能核实雷达，预览数据与实际战场一致", () => {
    const state = freshCampaign();
    state.completed = ["turnaround", "service"];
    const running = launchPlanned(state, "fusion");
    running.operation!.recoveries = 1;
    running.operation!.frames = previewOperation(state, "fusion").frames;
    running.operation!.integrity = { V1: 0, V2: 0 };
    const done = tick(running);
    const tier = getIntelAccessTier(networkFor(done));
    expect(tier).toBe(1);
    expect(hasTotalIntel(tier)).toBe(false);
    expect(done.fullView).toBe(false);
    const field = prepare(done, "final").operation!.battlefield;
    expect(missionPreview(missionSeed(done.seed, "final")).weather).toBe(field.weather.map((cell) => cell.kind).join(" + "));
    expect(previewOperation(done, "final").battlefield.radars).toEqual(field.radars);
    expect(field.radarIntel).toHaveLength(field.radars.length);
    for (const radar of field.radars) {
      expect(field.radarIntel.find((item) => item.radarId === radar.id)).toMatchObject({
        radarType: radar.type, level: "CONFIRMED", estimatedPosition: radar.position, positionErrorRadius: 0,
      });
    }
  });

  it("迁移在途百分比旧档时只更新情报，伪高百分比和旧开关都不能越权", () => {
    const active = tick(launchPlanned(freshCampaign(), "survey"));
    const saved = { ...active, quality: 100, fullView: true };
    const limited = restoreCampaign(saved, 2)!;
    expect(limited.fullView).toBe(false);
    expect(limited.operation?.frames).toEqual(active.operation?.frames);
    expect(limited.operation?.battlefield).toEqual(active.operation?.battlefield);
    const upgraded = restoreCampaign({ ...saved, quality: 70, completed: ["survey"], operation: {
      ...active.operation!, mission: "service",
    } }, 2)!;
    expect(upgraded.fullView).toBe(false);
    expect(upgraded.operation?.battlefield.radarIntel.every((report) => report.positionErrorRadius === 0)).toBe(true);
    expect(restoreCampaign(JSON.parse(JSON.stringify(upgraded)), 2)).toEqual(upgraded);
  });

  it("旧召回存档恢复为正常行动，已在返航的飞机不改变路线", () => {
    const state = tick(launchPlanned(freshCampaign(), "survey", ["A-01"]));
    const operation = { ...state.operation!, status: "recalling" };
    operation.frames[0] = { ...operation.frames[0], phase: "returning" };
    const resumed = restoreCampaign({ ...state, operation }, 2)!;
    expect(resumed.operation?.status).toBe("running");
    expect(resumed.operation?.frames[0].flight).toEqual(operation.frames[0].flight);
    expect(confirmRoutes(resumed)).toBe(resumed);
  });

  it("最后一次命中与全损同拍时判胜，刷新保留复盘，下一关仍有四架", () => {
    const active = launchPlanned(freshCampaign(), "survey", frameIds);
    const op = active.operation!;
    op.positions[0] = { ...home };
    op.integrity = { S1: 1, S2: 0 };
    for (const frame of op.frames) frame.flight!.aircraft.fuelRemaining = 0.01;
    const won = tick(active);
    expect(won.result).toMatchObject({ success: true, recoveries: 0, losses: 4 });
    expect(won.completed).toEqual(["survey"]);
    expect(getIntelAccessTier(networkFor(won))).toBe(1);
    const saved = restoreCampaign(JSON.parse(JSON.stringify(won)), 3)!;
    expect(saved.debriefs.survey!.frames.every(frame => frame.phase === "lost")).toBe(true);
    expect(saved.debriefs.survey!.battlefield.events.at(-1)?.type).toBe("MISSION_SUCCESS");
    expect(prepare(saved, "service").operation!.frames.map(f => f.id)).toEqual(frameIds);
  });

  it("清空目标后等待在空飞机结算，即使无回收且另有待命机也成功", () => {
    const active = launchPlanned(freshCampaign(), "survey", ["A-01"]);
    active.operation!.integrity = { S1: 0, S2: 0 };
    const pending = tick(active);
    expect(pending.result).toBeNull();
    pending.operation!.frames[0].flight!.aircraft.fuelRemaining = 0;
    expect(tick(pending).result).toMatchObject({ success: true, recoveries: 0, losses: 1 });
  });

  it("目标未清且全部飞机损失时结束任务，保留同一节点的重试机会", () => {
    const initial = launchPlanned(freshCampaign(), "survey", frameIds);
    const lost: State = { ...initial, operation: {
      ...initial.operation!, frames: initial.operation!.frames.map((frame) => ({ ...frame, phase: "lost", flight: undefined })),
    } };
    const finished = tick(lost, 0.25);
    expect(finished.result).toMatchObject({ success: false, losses: 4 });
    expect(available(finished, "survey")).toBe(true);
  });

  it("旧版在空存档保留目标进度，转换当前坐标与回收点", () => {
    const state = launchPlanned(freshCampaign(), "survey", ["A-01"]);
    const { battlefield: _battlefield, frames, ...operation } = state.operation!;
    const legacy = { ...state, operation: {
      ...operation, integrity: { S1: 1, S2: 2 },
      frames: frames.map((frame) => frame.id === "A-01" ? {
        ...frame, phase: "returning", leg: { from: { x: 50, y: 20 }, to: { x: 15, y: 73 }, duration: 4, elapsed: 2 },
      } : frame),
    } };
    const restored = restoreCampaign(legacy, 1)?.operation;
    expect(restored?.integrity).toEqual({ S1: 1, S2: 2 });
    expect(restored?.frames[0].flight?.aircraft.position).toEqual({ x: 325, y: 465 });
    expect(restored?.frames[0].flight?.route.waypoints.at(-1)?.kind).toBe("RECOVERY");
  });
});
