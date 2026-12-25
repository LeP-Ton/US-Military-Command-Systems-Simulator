import { describe, expect, it } from "vitest";
import { confirmRoutes, editRoute, freshCampaign, home, prepare, previewOperation, tick, type State } from "./game";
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
    expect(saved.operation!.frames).toEqual(frames);
    expect(restoreCampaign({ ...state, rules: undefined })).toBeUndefined();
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
    expect(restoreCampaign(JSON.parse(JSON.stringify(state)))?.debriefs.survey?.battlefield.seed).toBe(op.battlefield.seed);
  });
});
