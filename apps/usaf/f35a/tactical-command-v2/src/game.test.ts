import { missionTerrain, terrainFor } from "@usaf/tactical-v2/terrain";
import { describe, expect, it } from "vitest";
import {
  confirmRoutes, editRoute, endMission, frameIds, freshCampaign, home, prepare, previewOperation, tick,
  type FrameId, type State,
} from "./game";
import { restoreCampaign } from "./persistence";

function plan() {
  let state = prepare(freshCampaign("VALLEY"), "survey");
  state = editRoute(state, "A-01", { type: "ADD_WAYPOINT", position: { x: home.x + 22, y: home.y } });
  return editRoute(state, "A-02", { type: "ADD_WAYPOINT", position: { x: home.x, y: home.y - 22 } });
}

describe("二代机群", () => {
  it("预览与出动共用地形种子，两个航班每拍只推进一次战场", () => {
    const preview = previewOperation(freshCampaign("VALLEY"), "survey");
    let state = confirmRoutes(plan());
    expect(state.operation!.battlefield.seed).toBe(preview.battlefield.seed);
    expect(state.operation!.battlefield.terrain).toEqual([]);
    for (let i = 0; i < 60; i++) state = tick(state);
    const { frames, battlefield } = state.operation!;
    expect(battlefield.elapsedMs).toBeCloseTo(1000);
    expect(frames[0].flight!.aircraft.position.x).toBeGreaterThan(home.x);
    expect(frames[1].flight!.aircraft.position.y).toBeLessThan(home.y);
    expect(frames[2].flight).toBeUndefined();
    expect(frames[0].flight!.elapsedMs).toBeCloseTo(1000);
    const saved = restoreCampaign(JSON.parse(JSON.stringify(state)))!;
    expect(saved.operation!.battlefield.seed).toBe(battlefield.seed);
    expect(saved.operation!.battlefield).toMatchObject({ terrainVersion: "km-2" });
    expect(missionTerrain(saved.operation!.battlefield, "F-35A")).toBe(missionTerrain(preview.battlefield, "F-35A"));
    expect(saved.operation!.frames).toEqual(frames);
    expect(restoreCampaign({ ...state, rules: undefined })).toBeUndefined();
  });

  it("旧任务中追加架次不替换四公里地表", () => {
    let state = tick(confirmRoutes(plan()));
    const stored = JSON.parse(JSON.stringify(state));
    delete stored.operation.battlefield.terrainVersion;
    state = restoreCampaign(stored)!;
    state = editRoute(state, "A-03", { type: "ADD_WAYPOINT", position: { x: home.x + 20, y: home.y } });
    const op = tick(confirmRoutes(state)).operation!;
    expect(op.frames[2].flight).toBeDefined();
    expect(op.battlefield).not.toHaveProperty("terrainVersion");
    expect(missionTerrain(op.battlefield, "F-35A")).toBe(terrainFor(op.battlefield.seed, "F-35A"));
  });

  it("回收后保留航线并等待手动确认，再次出动沿用战场", () => {
    let state = confirmRoutes(plan());
    for (let i = 0; i < 1200; i++) state = tick(state);
    const op = state.operation!;
    expect(op.recoveries).toBe(2);
    expect(op.frames[0].phase).toBe("ready");
    expect(op.frames[0].plannedRoute?.waypoints).toHaveLength(3);
    const second = confirmRoutes(state).operation!;
    expect(second.frames[0].sorties).toBe(2);
    expect(second.frames[1].flight!.aircraft.payloadRemaining).toBe(2);
    expect(second.battlefield.elapsedMs).toBe(op.battlefield.elapsedMs);
  });

  it("双机连续攻击不同目标，全部返航后固化复盘", () => {
    let state: State = plan();
    const op = state.operation!;
    op.positions = [{ ...home }, { x: home.x + 2, y: home.y - 2 }];
    state = confirmRoutes(state);
    state = tick(tick(state));
    expect(state.operation!.integrity).toEqual({ S1: 0, S2: 0 });
    expect(state.operation!.frames[0].flight?.attackedTargetIds).toEqual(["S1", "S2"]);
    for (let i = 0; i < 1200 && state.operation; i++) state = tick(state);
    expect(state.result?.success).toBe(true);
    expect(state.roster).toEqual(frameIds);
    expect(state.result?.reinforcement).toBeUndefined();
    expect(restoreCampaign(JSON.parse(JSON.stringify(state)))?.debriefs.survey?.battlefield.seed).toBe(op.battlefield.seed);
  });
});

function reload(state: State) {
  return restoreCampaign(JSON.parse(JSON.stringify(state)))!;
}

// 从最后一架飞机落地后的结算时刻开始，避免测试依赖某个随机战场的难度。
function settle(state: State, losses: readonly FrameId[], cleared = true) {
  const op = state.operation!;
  op.status = "running";
  if (cleared) for (const id of Object.keys(op.integrity)) op.integrity[id] = 0;
  for (const frame of op.frames) {
    if (losses.includes(frame.id)) frame.phase = "lost";
  }
  const returned = op.frames.find(f => f.phase === "ready");
  if (returned) {
    returned.sorties = 2;
    op.recoveries = 2;
  }
  return tick(state);
}

describe("河谷战役编制", () => {
  it("三机损失后保留幸存机，随后无损逐关补到满编，复盘保持原样", () => {
    const won = settle(prepare(freshCampaign(), "survey"), ["A-01", "A-02", "A-03"]);
    expect(won.result).toMatchObject({ success: true, recoveries: 2, losses: 3, reinforcement: "A-01" });
    expect(won.roster).toEqual(["A-01", "A-04"]);
    const saved = reload(reload(won));
    expect(saved.roster).toEqual(won.roster);
    expect(previewOperation(saved, "service").frames.map(f => f.id)).toEqual(won.roster);
    const second = prepare(saved, "service");
    expect(second.operation!.frames.map(f => f.id)).toEqual(won.roster);
    expect(second.operation!.frames.every(f => f.phase === "ready" && f.sorties === 0)).toBe(true);
    expect(second.operation!.recoveries).toBe(0);
    const third = settle(second, []);
    expect(third.roster).toEqual(["A-01", "A-02", "A-04"]);
    const last = settle(prepare(third, "fusion"), []);
    expect(last.roster).toEqual(frameIds);
    expect(last.debriefs.survey!.frames.map(f => f.phase)).toEqual(["lost", "lost", "lost", "ready"]);
    expect(last.debriefs.service!.frames).toHaveLength(2);
    expect(prepare(last, "final").operation!.frames).toHaveLength(4);
  });

  it("全损同拍摧毁最后目标时判胜，只补一架，单机存档可重试并继续过关", () => {
    const active = confirmRoutes(plan());
    const op = active.operation!;
    op.positions[0] = { ...home };
    op.integrity = { S1: 1, S2: 0 };
    for (const frame of op.frames) {
      if (frame.flight) frame.flight.aircraft.fuelRemaining = 0.01;
      else frame.phase = "lost";
    }
    const won = reload(tick(active));
    expect(won.result).toMatchObject({ success: true, recoveries: 0, losses: 4, reinforcement: "A-01" });
    expect(won.roster).toEqual(["A-01"]);
    expect(won.debriefs.survey!.frames.every(f => f.phase === "lost")).toBe(true);
    expect(won.debriefs.survey!.battlefield.events.at(-1)?.type).toBe("MISSION_SUCCESS");
    const single = reload(prepare(won, "service"));
    expect(single.operation!.frames.map(f => f.id)).toEqual(["A-01"]);
    const failed = reload(settle(single, single.roster, false));
    expect(failed.roster).toEqual(["A-01"]);
    expect(failed.result?.success).toBe(false);
    const retry = prepare(failed, "service");
    expect(retry.operation!.frames).toHaveLength(1);
    const next = settle(retry, []);
    expect(next.roster).toEqual(["A-01", "A-02"]);
    const final = prepare(settle(prepare(next, "fusion"), next.roster), "final");
    expect(final.roster).toEqual(["A-01"]);
    const victory = reload(settle(final, final.roster));
    expect(victory.completed).toEqual(["survey", "service", "fusion", "final"]);
    expect(victory.result).toMatchObject({ success: true, losses: 1, recoveries: 0 });
  });

  it("目标未清且机队全损时失败，重试和改选均恢复本关三机编制", () => {
    const first = settle(prepare(freshCampaign(), "survey"), ["A-02", "A-03"]);
    expect(first.roster).toEqual(["A-01", "A-02", "A-04"]);
    const failed = reload(settle(prepare(first, "service"), first.roster, false));
    expect(failed.result).toMatchObject({ success: false, losses: 3 });
    expect(failed.result?.reinforcement).toBeUndefined();
    expect(failed.result?.snapshot?.frames.every(f => f.phase === "lost")).toBe(true);
    for (const id of ["service", "relay"] as const) {
      const op = prepare(failed, id).operation!;
      expect(op.frames.map(f => f.id)).toEqual(first.roster);
      expect(op.frames.every(f => f.phase === "ready" && !f.flight)).toBe(true);
      expect(Object.values(op.integrity).every(n => n > 0)).toBe(true);
    }
    const retried = settle(prepare(failed, "service"), ["A-04"]);
    expect(retried.roster).toEqual(["A-01", "A-02", "A-03"]);
    expect(retried.failed).toEqual([]);
    expect(retried.completed).toEqual(["survey", "service"]);
  });

  it("减员后刷新保留在空状态，主动结束不发放增援，重开战役恢复四机", () => {
    const first = settle(prepare(freshCampaign(), "survey"), ["A-01", "A-02", "A-03"]);
    let state = prepare(first, "service");
    state = editRoute(state, "A-04", { type: "ADD_WAYPOINT", position: { x: home.x + 90, y: home.y } });
    state = tick(confirmRoutes(reload(state)));
    state.operation!.frames[0].phase = "lost";
    const saved = reload(state);
    expect(saved.operation!.frames.map(f => f.phase)).toEqual(["lost", "outbound"]);
    expect(saved.operation!.frames[1].flight).toBeDefined();
    const aborted = endMission(saved);
    expect(aborted.roster).toEqual(first.roster);
    expect(prepare(aborted, "service").operation!.frames.map(f => f.id)).toEqual(first.roster);
    expect(freshCampaign(first.seed).roster).toEqual(frameIds);
  });

  it("旧河谷存档按原四机编制继续任务，拒绝重复机号和编制不符的任务", () => {
    const old = { ...tick(confirmRoutes(plan())), roster: undefined };
    const saved = restoreCampaign(JSON.parse(JSON.stringify(old)))!;
    expect(saved.roster).toEqual(frameIds);
    expect(saved.operation!.frames).toEqual(old.operation!.frames);
    expect(restoreCampaign({ ...saved, roster: ["A-01", "A-04"] })).toBeUndefined();
    expect(restoreCampaign({ ...freshCampaign(), roster: [] })).toBeUndefined();
    expect(restoreCampaign({ ...freshCampaign(), roster: ["A-01", "A-01"] })).toBeUndefined();
    expect(restoreCampaign({ ...freshCampaign(), roster: ["A-01", "A-05"] })).toBeUndefined();
  });
});
