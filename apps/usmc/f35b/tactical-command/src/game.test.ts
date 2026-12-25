import { describe, expect, it } from "vitest";
import { createFlightPlan, editFlightPlan, getIntelAccessTier, missionEffectKey, battlefieldPreview } from "@usaf/tactical";
import {
  available, campaignStatus, capacityUsed, dispatch, endAction, endMission, freshCampaign, healthOf, missionFor, networkFor, maxWindows, remainingStages, missions, objectiveView, battlefieldFor,
  prepare, restoreCampaign, executeSupport, enemyFor, supportAvailable, sites, start, tick, updateDraft,
} from "./game";
import type { State } from "./game";

function advance(initial: State, until: (state: State) => boolean): State {
  let state = initial;
  for (let i = 0; i < 4500 && !until(state); i += 1) state = tick(state, 0.25);
  expect(until(state)).toBe(true);
  return state;
}

const settle = (state: State) => advance(state, (next) => next.action === null);

function openEast(seed?: string) {
  return executeSupport(freshCampaign(seed), "east", "deploy");
}

function linkEast(seed?: string) {
  return executeSupport(openEast(seed), "east", "connect");
}

function firstStage(state: State) {
  return settle(dispatch(start(state, "east-open"), "B-01", "E1", "east"));
}

function secondStage(state: State) {
  const opening = start(firstStage(state), "east-link");
  const ready = advance(opening, (next) => next.frames[0].phase === "ready");
  const first = dispatch(ready, "B-01", "E2", "east");
  return settle(dispatch(first, "B-02", "E2", "rear"));
}

describe("F-35B 前进基地战役", () => {
  it("在召回途中立即退出，释放预约并保留已用时段、战果和损失", () => {
    const planned = prepare(openEast(), "east-open");
    expect(endMission(planned)).toBe(planned);
    const active = dispatch(start(planned, "east-open"), "B-01", "E1", "east");
    active.integrity["east-open"] = { E1: 0 };
    active.frames[1].phase = "lost";
    expect(capacityUsed(active, "east")).toBe(1);
    const ended = endMission(endAction(active));
    expect(ended).toMatchObject({ action: null, result: null, used: active.used, completed: [], failed: ["east-open"] });
    expect(ended.deployment).toBeUndefined();
    expect(ended.integrity).toEqual(active.integrity);
    expect(ended.frames[0]).toMatchObject({ base: "rear", phase: "waiting" });
    expect(ended.frames[1].phase).toBe("lost");
    expect(capacityUsed(ended, "east")).toBe(0);
    expect(tick(ended)).toBe(ended);
    expect(endMission(ended)).toBe(ended);
    const restored = restoreCampaign(JSON.parse(JSON.stringify(ended)), 2)!;
    expect(restored.action).toBeNull();
    expect(available(restored, "east-open")).toBe(true);
    expect(restored.frames.every((frame) => !frame.flight)).toBe(true);
  });

  it("立即结束转场不产生战役节点或额外时段，原基地满位时回后方待整备", () => {
    const state = openEast();
    state.frames[0].base = "east";
    state.frames[1].base = "east";
    const active = dispatch(start(state, "redeploy"), "B-01", "", "rear");
    active.frames[2].base = "east";
    const ended = endMission(active);
    expect(ended.action).toBeNull();
    expect(ended.used).toBe(state.used + 1);
    expect(ended.frames[0]).toMatchObject({ base: "rear", phase: "waiting" });
    expect(capacityUsed(ended, "east")).toBe(2);
    expect(ended.failed).toEqual([]);
  });

  it("基地仍按席位和库存接收整备，受限时暂停计时", () => {
    const initial = start(freshCampaign(), "east-open");
    for (const frame of initial.frames.slice(0, 3)) frame.phase = "waiting";
    const admitted = tick(initial, 1);
    expect(admitted.frames.map((frame) => frame.phase)).toEqual(["servicing", "servicing", "waiting", "ready"]);
    expect(admitted.bases.rear.stock).toBe(initial.bases.rear.stock - 2);
    expect(admitted.frames[0].remaining).toBe(24);
    const paused = tick({ ...admitted, action: { ...admitted.action!, restricted: ["rear"] } }, 1);
    expect(paused.frames[0].remaining).toBe(24);
    const ready = tick(admitted, 24);
    expect(ready.frames.map((frame) => frame.phase)).toEqual(["ready", "ready", "servicing", "ready"]);
    expect(ready.bases.rear.stock).toBe(initial.bases.rear.stock - 3);
  });

  it("两次情报行动共用前序判断，跳过首关只能补录一级，保障不改变权限", () => {
    const state = freshCampaign();
    const key = (current: State) => {
      const { nodes } = networkFor(current);
      return missionEffectKey(nodes, nodes.find((node) => node.code === "B-08")!);
    };
    expect(networkFor(state).nodes.map((node) => node.type)).toEqual([
      "INTEL", "STRIKE", "STRIKE", "SEAD", "SEAD", "COMMAND_STRIKE", "STRIKE",
      "INTEL", "COMMAND_STRIKE", "SEAD", "FINAL_STRIKE",
    ]);
    expect(key(state)).toBe("INTEL_2_CONDITIONAL");
    expect(key(firstStage(openEast()))).toBe("INTEL_2");
    state.completed = ["west-open", "west-link", "reserve"];
    state.used = 3;
    expect(key(state)).toBe("INTEL_2_RECOVERY");
    const started = start(state, "east-survey");
    started.integrity["east-survey"] = { E3: 0 };
    started.action!.returned = 1;
    const done = tick(started);
    const deployed = executeSupport(done, "west", "deploy");
    const linked = executeSupport(deployed, "west", "connect");
    const ready = settle(endAction(start(linked, "redeploy")));
    expect(ready.used).toBe(7);
    expect(getIntelAccessTier(networkFor(ready))).toBe(1);
    expect(ready.fullView).toBe(false);
    expect(start(ready, "final").action!.battlefield.radarIntel.every((r) => r.positionErrorRadius === 0)).toBe(true);
  });

  it("按各任务的真实目标布防，火控避开全部基地中心，包括紧贴西部基地的 W4", () => {
    for (const mission of missions) {
      const state = freshCampaign();
      const field = battlefieldFor(state, mission.id);
      const targets = objectiveView(state, mission.id);
      const guards = field.radars.filter((r) => r.type === "FIRE_CONTROL");
      for (const base of Object.values(sites)) {
        for (const r of guards) {
          expect(Math.hypot(r.position.x - base.point.x, r.position.y - base.point.y)).toBeGreaterThan(r.range);
        }
      }
      for (const target of targets) {
        expect(guards.some((r) => Math.hypot(r.position.x - target.point.x, r.position.y - target.point.y)
          + target.attackRadius + 20 <= r.range)).toBe(true);
      }
      if (targets.length) {
        expect(field.target.position).toEqual(targets[0].point);
        for (const r of field.radars) {
          expect(targets.some((t) => Math.hypot(r.position.x - t.point.x, r.position.y - t.point.y) <= r.range)).toBe(true);
        }
      }
    }
  });

  it("锁定预览按实际地图与当前权限生成，不扣时段也不能出动", () => {
    const state = freshCampaign();
    const field = battlefieldFor(state, "final");
    expect(battlefieldPreview(field)).toEqual({
      radarDensity: field.radars.length, weather: field.weather.map((cell) => cell.kind).join(" + "),
    });
    expect(prepare(state, "final")).toBe(state);
    expect(start(state, "final")).toBe(state);
    expect(state).toEqual(freshCampaign());
  });

  it("旧西区战果按实际完成节点保留权限，旧报告和视图开关不能越权", () => {
    const saved = { ...freshCampaign(), reports: { east: 4, west: 4 }, fullView: true };
    expect(restoreCampaign(saved, 2)?.fullView).toBe(false);
    const old = restoreCampaign({ ...saved, completed: ["west-open", "west-link", "reserve", "west-survey"] }, 2)!;
    expect(old).not.toHaveProperty("reports");
    expect(getIntelAccessTier(networkFor(old))).toBe(2);
    expect(enemyFor(old)).toMatchObject({ radarCoverageModifier: 0.9, radarScanRateModifier: 1 });
    const planning = prepare(old, "final");
    const closed = restoreCampaign(JSON.parse(JSON.stringify({ ...planning, fullView: false })), 2)!;
    expect(closed.fullView).toBe(false);
    expect(getIntelAccessTier(networkFor(closed))).toBe(2);
    expect(start(closed, "final").fullView).toBe(false);
    expect(prepare({ ...closed, deployment: undefined }, "final").fullView).toBe(true);
  });

  it("旧在途任务刷新时补齐雷达，保留航线与回收预约，不重复施加任务影响", () => {
    const active = dispatch(start(firstStage(openEast()), "east-link"), "B-02", "E2", "east");
    const old = { ...active, reports: { east: 2 }, action: { ...active.action!,
      battlefield: { ...active.action!.battlefield, radarIntel: [] } } };
    const restored = restoreCampaign(old, 2)!;
    expect(restored.frames).toEqual(active.frames);
    expect(restored.action?.battlefield).toEqual(active.action?.battlefield);
    expect(restored.bases).toEqual(active.bases);
    expect(restoreCampaign(JSON.parse(JSON.stringify(restored)), 2)).toEqual(restored);
  });

  it("规划草稿可逐机保存和恢复，派遣只清除本机草稿", () => {
    const prepared = prepare(openEast(), "east-open");
    const objective = missionFor("east-open").objectives[0];
    const route = editFlightPlan(createFlightPlan(sites.rear.point, objective.point, sites.rear.point), {
      type: "ADD_WAYPOINT", position: { x: 270, y: 710 },
    }, false);
    const rearOrder = { target: objective.id, recovery: "rear" as const, route };
    const eastOrder = { target: objective.id, recovery: "east" as const };
    const planned = updateDraft(updateDraft(prepared, "B-01", rearOrder), "B-02", eastOrder);
    const restored = restoreCampaign(JSON.parse(JSON.stringify(planned)), 2)!;
    expect(restored).toMatchObject({ used: 1, action: null, deployment: { drafts: { "B-01": rearOrder, "B-02": eastOrder } } });
    expect(prepare(restored, "west-open").deployment?.drafts).toEqual({});
    const running = start(restored, "east-open");
    expect(dispatch(running, "B-01", objective.id, "west", route)).toBe(running);
    const dispatched = dispatch(running, "B-01", objective.id, "rear", route);
    expect(dispatched.frames[0].flight?.sortie.route).toEqual(route);
    expect(dispatched.deployment?.drafts).toEqual({ "B-02": eastOrder });
    expect(settle(endAction(dispatched)).deployment).toBeUndefined();
  });

  it("单弹出动命中后刷新不补弹，旧投弹标记和原型余弹均可恢复", () => {
    const outbound = dispatch(start(openEast(), "east-open"), "B-01", "E1", "east");
    expect(outbound.frames[0].flight!.sortie.aircraft.payloadRemaining).toBe(1);
    const fired = advance(outbound, (state) => state.frames[0].flight?.sortie.aircraft.payloadRemaining === 0);
    for (const variant of ["主线", "原型", "当前"]) {
      const saved = JSON.parse(JSON.stringify(fired));
      const sortie = saved.frames[0].flight.sortie;
      if (variant !== "当前") delete sortie.attackedTargetIds;
      if (variant === "主线") {
        delete sortie.aircraft.payloadRemaining;
        sortie.fired = true;
      }
      const restored = restoreCampaign(saved, variant === "当前" ? 3 : 2)!;
      expect(restored.frames[0].flight!.sortie.aircraft.payloadRemaining).toBe(0);
      expect(tick(restored).integrity).toEqual(fired.integrity);
      expect(capacityUsed(restored, "east")).toBe(1);
    }
  });

  it("关闭的基地无法预约，独立部署后可跨区回收并保留驻机", () => {
    const closed = start(freshCampaign(), "east-open");
    expect(dispatch(closed, "B-01", "E1", "east")).toBe(closed);
    const initial = start(openEast(), "east-open");
    const outbound = dispatch(initial, "B-01", "E1", "east");
    expect(outbound.frames[0].flight?.sortie.aircraft.speed).toBe(4.3);
    const nextOutbound = dispatch(outbound, "B-02", "E1", "east");
    expect(capacityUsed(nextOutbound, "east")).toBe(2);
    expect(dispatch(nextOutbound, "B-03", "E1", "east")).toBe(nextOutbound);
    const next = settle(nextOutbound);
    expect(next.bases.east).toMatchObject({ active: true, linked: false });
    expect(next.frames[0]).toMatchObject({ base: "east", phase: "waiting" });
    expect(next.frames[0].lastRoute?.waypoints[0].position).toEqual(sites.rear.point);
    expect(next.frames[0].lastRoute?.waypoints.at(-1)?.position).toEqual(sites.east.point);
    expect(capacityUsed(next, "east")).toBe(2);
    expect(available(next, "west-open")).toBe(false);
    expect(available(next, "west-link")).toBe(true);
  });

  it("部署及开线占用富余时段，调拨守恒、到货和转场不推进主线", () => {
    const initial = freshCampaign();
    expect(executeSupport(initial, "west", "connect")).toBe(initial);
    expect(executeSupport(initial, "west", "ship")).toBe(initial);
    const linked = linkEast();
    expect(linked.completed).toEqual([]);
    expect(linked.used).toBe(2);
    expect(linked.bases.east).toMatchObject({ active: true, linked: true, stock: 2, bays: 1 });
    expect(linked.bases.rear.stock).toBe(initial.bases.rear.stock - 2);
    expect(executeSupport(linked, "east", "deploy")).toBe(linked);
    const pending = executeSupport(executeSupport(linked, "east", "ship"), "east", "ship");
    expect(pending.bases.rear.stock).toBe(linked.bases.rear.stock - 2);
    expect(pending.bases.east.stock).toBe(2);
    expect(executeSupport(pending, "east", "ship")).toBe(pending);
    const finished = settle(endAction(start(pending, "redeploy")));
    expect(finished.bases.east.stock).toBe(4);
    expect(finished.deliveries.east).toBe(0);
    expect(finished.used).toBe(3);
    expect(finished.completed).toEqual(linked.completed);
    expect(enemyFor(finished)).toEqual(enemyFor(initial));
    expect(remainingStages(finished)).toBe(5);
    expect(available(finished, "redeploy")).toBe(false);
    expect(supportAvailable(finished, "west", "deploy")).toBe(false);
    expect(campaignStatus({ ...finished, used: maxWindows - 4 })).toBe("lost");
  });

  it("保留中止前的目标进度，并拒绝回收至尚未开放的基地", () => {
    const plan = start(firstStage(openEast()), "east-link");
    expect(executeSupport(plan, "east", "connect")).toBe(plan);
    expect(dispatch(plan, "B-02", "E2", "west")).toBe(plan);
    const [target] = missionFor("east-link").objectives;
    const launched = dispatch(plan, "B-02", "E2", "rear");
    const halfway = advance(launched, (state) => healthOf(state, "east-link", target) === 1);
    const aborted = settle(endAction(halfway));
    expect(aborted.result?.success).toBe(false);
    expect(healthOf(aborted, "east-link", target)).toBe(1);
    expect(available(aborted, "east-link")).toBe(true);
    expect(available(aborted, "final")).toBe(false);
  });

  it("基于同一条前进保障线完成两区终局目标", () => {
    // 固定按默认直飞航线可以完整通关的种子，不关闭防空。
    const linked = secondStage(linkEast("SHORE-95"));
    expect(start(linked, "final")).toBe(linked);
    const reserve = settle(dispatch(start(linked, "reserve"), "B-03", "R1", "rear"));
    expect(reserve.bases.rear.stock).toBeLessThanOrEqual(linked.bases.rear.stock);
    expect(enemyFor(reserve).commanderCoordinationModifier).toBeCloseTo(0.65);
    const survey = settle(dispatch(start(reserve, "east-survey"), "B-01", "E3", "east"));
    expect(getIntelAccessTier(networkFor(survey))).toBe(2);
    expect(survey.fullView).toBe(true);
    expect(available(survey, "rotation")).toBe(false);
    let state = start(survey, "final");
    for (let i = 0; i < 4500 && state.action; i += 1) {
      const mission = missionFor("final");
      for (const frame of state.frames) {
        if (frame.phase !== "ready") continue;
        const spec = mission.objectives.find((target) => healthOf(state, "final", target) >
          state.frames.filter((plane) => plane.flight?.objective === target.id).length);
        if (spec) state = dispatch(state, frame.id, spec.id, frame.base);
      }
      state = tick(state, 0.25);
    }
    expect(campaignStatus(state)).toBe("won");
    expect(state.result).toMatchObject({ mission: "final", success: true });
  });

  it("任何作战分支都不会启用基地、开线、扩建或增加库存", () => {
    const initial = freshCampaign();
    const network = networkFor(initial);
    expect(network.nodes).toHaveLength(11);
    function walk(state: State): number {
      if (campaignStatus(state) === "won") return 1;
      let paths = 0;
      for (const { id } of network.nodes.filter((node) => available(state, node.id))) {
        const running = start(state, id);
        const cleared = Object.fromEntries(missionFor(id).objectives.map((spec) => [spec.id, 0]));
        running.integrity = { ...running.integrity, [id]: cleared };
        running.action!.returned = 1;
        const next = tick(running);
        expect(next.bases).toEqual(initial.bases);
        expect(next.completed).toEqual([...state.completed, id]);
        paths += walk(next);
      }
      return paths;
    }
    expect(walk(initial)).toBe(36);
  });

  it("完成目标但没有回收，不能获得情报或基地", () => {
    const initial = start(freshCampaign(), "east-open");
    const outbound = dispatch(initial, "B-01", "E1", "rear");
    const hit = advance(outbound, (state) => state.integrity["east-open"]?.E1 === 0);
    const lost: State = { ...hit, frames: hit.frames.map((frame) =>
      frame.flight ? { ...frame, phase: "lost", flight: undefined } : frame) };
    const failed = settle(endAction(lost));
    expect(getIntelAccessTier(networkFor(failed))).toBe(0);
    expect(failed.bases.east).toMatchObject({ active: false, stock: 0 });
    expect(available(failed, "west-open")).toBe(true);
    expect(networkFor(failed).nodes[0].status).toBe("FAILED");
  });

  it("旧版同层另一项的规划继续有效，刷新仍保留回收草稿", () => {
    const old = { ...openEast(), completed: ["east-open"], failed: undefined, deployment: {
      mission: "west-open", aircraftId: "B-02", drafts: { "B-02": { target: "W1", recovery: "west" } },
    } };
    const restored = restoreCampaign(old, 2)!;
    expect(available(restored, "west-open")).toBe(true);
    const resumed = restoreCampaign(JSON.parse(JSON.stringify(restored)), 2)!;
    expect(start(resumed, "west-open").deployment).toEqual(old.deployment);
  });

  it("防空压制仅影响敌方覆盖，作战不自动解除繁忙限制", () => {
    const before = freshCampaign();
    before.completed = ["east-open", "east-link", "reserve"];
    before.used = 3;
    before.bases.east = { ...before.bases.east, active: true, linked: true, stock: 1, activity: 3 };
    const survey = start(before, "west-survey");
    survey.integrity["west-survey"] = { W4: 0 };
    survey.action!.returned = 1;
    const verified = tick(survey);
    expect(getIntelAccessTier(networkFor(verified))).toBe(1);
    expect(verified.fullView).toBe(false);
    expect(enemyFor(verified).radarCoverageModifier).toBeCloseTo(0.9);
    const rotate = start(executeSupport(before, "east", "ship"), "rotation");
    rotate.integrity.rotation = { R2: 0 };
    rotate.action!.returned = 1;
    rotate.action!.launches.east = 1;
    const rotated = tick(rotate);
    expect(rotated.bases.east).toMatchObject({ stock: 2, activity: 3 });
    expect(enemyFor(rotated).commanderCoordinationModifier).toBeCloseTo(0.45);
    expect(start(rotated, "final").action?.battlefield.radarScanRateModifier).toBeCloseTo(0.63);
    expect(rotated.bases.west).toMatchObject({ stock: 0, active: false });
    expect(available(rotated, "final")).toBe(true);
  });

  it("旧战役迁移不会因为阶段增加立即失败，也不会复活已结束的战役", () => {
    const old = { ...freshCampaign(), failed: undefined, windowLimit: undefined };
    const restored = restoreCampaign({ ...old, used: 5 }, 2)!;
    expect(campaignStatus(restored)).toBe("running");
    expect(restored.windowLimit - restored.used).toBe(5);
    expect(campaignStatus(restoreCampaign({ ...old, used: 6 }, 2)!)).toBe("lost");
  });

  it("迁移旧的跨基地回收航段并保留原有库存和预约", () => {
    const state = start(freshCampaign(), "east-open");
    const { battlefield: _battlefield, ...action } = state.action!;
    const legacy = { ...state, deployment: undefined, action, frames: state.frames.map((frame) => frame.id === "B-01" ? {
      ...frame, phase: "outbound", flight: {
        origin: "rear", recovery: "east", fallback: "rear", objective: "E1",
        leg: { from: { x: 14, y: 70 }, to: { x: 62, y: 61 }, duration: 2, elapsed: 1 },
      },
    } : frame) };
    const restored = restoreCampaign(legacy, 1)!;
    expect(restored.bases).toEqual(state.bases);
    expect(capacityUsed(restored, "east")).toBe(1);
    expect(restored.frames[0].flight?.sortie.aircraft.position).toEqual({ x: 380, y: 655 });
    expect(restored.deployment?.mission).toBe("east-open");
  });
});
