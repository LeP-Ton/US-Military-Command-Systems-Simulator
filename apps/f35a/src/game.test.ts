import { describe, expect, it } from "vitest";
import { available, editRoute, frameIds, freshCampaign, planFor, prepare, recall, restoreCampaign, start, tick, updateOrder } from "./game";
import type { State } from "./game";

function settle(initial: State): State {
  let state = initial;
  for (let i = 0; i < 14000 && state.operation; i += 1) state = tick(state, 0.25);
  expect(state.operation).toBeNull();
  return state;
}

describe("F-35A 机队战役", () => {
  it("双目标逐个消耗弹药，刷新后不重复攻击，整备后按下一轮指令补满", () => {
    let state = tick(updateOrder(start(freshCampaign(), "survey", ["A-01"]), "A-01", { secondary: "S2" }));
    const first = () => state.operation!.frames[0];
    expect(first().flight?.aircraft).toMatchObject({ model: "F35A", payloadRemaining: 2, fuelCapacity: 2600 });
    expect(first().flight?.route.waypoints.map(({ id }) => id)).toEqual(["insertion", "objective", "secondary", "recovery"]);
    state = updateOrder(state, "A-01", { secondary: undefined });
    for (let i = 0; i < 900 && first().target === "S1"; i++) state = tick(state, 0.25);
    expect(state.operation!.integrity).toEqual({ S1: 1, S2: 2 });
    expect(first()).toMatchObject({ target: "S2", phase: "outbound", flight: { aircraft: { payloadRemaining: 1 } } });
    state = restoreCampaign(JSON.parse(JSON.stringify(state)), 2)!;
    for (let i = 0; i < 900 && first().phase === "outbound"; i++) state = tick(state, 0.25);
    expect(first()).toMatchObject({ phase: "returning", flight: { aircraft: { payloadRemaining: 0 } } });
    expect(state.operation!.integrity).toEqual({ S1: 1, S2: 1 });
    expect(state.operation!.battlefield.events.filter((event) => event.type === "ATTACK")).toHaveLength(2);
    for (let i = 0; i < 1000 && first().sorties === 1; i++) state = tick(state, 0.25);
    expect(first().sorties).toBe(2);
    expect(first().flight?.aircraft.payloadRemaining).toBe(2);
    expect(first().flight?.route.waypoints).toHaveLength(3);
  });

  it("增删第二目标保留自定义航点，出动分配计入第二目标的在途飞机", () => {
    const position = { x: 200, y: 600 };
    const planned = editRoute(prepare(freshCampaign(), "survey", frameIds), "A-01", { type: "ADD_WAYPOINT", position });
    const dual = updateOrder(planned, "A-01", { secondary: "S2" });
    const op = dual.operation!;
    expect(planFor(op, op.frames[0]).waypoints.map(({ position }) => position)).toContainEqual(position);
    const single = updateOrder(dual, "A-01", { secondary: undefined }).operation!;
    expect(planFor(single, single.frames[0])).toEqual(planned.operation!.frames[0].plan?.route);
    const launched = tick(start(dual, "survey")).operation!;
    const orders = launched.frames.flatMap(({ target, secondary }) => [target, secondary]).filter(Boolean);
    expect(orders.sort()).toEqual(["S1", "S1", "S2", "S2"]);
  });

  it("第二目标不能与首目标重复，召回时取消全部待执行指令", () => {
    const state = start(freshCampaign(), "survey", ["A-01"]);
    const single = tick(updateOrder(state, "A-01", { target: "S1", secondary: "S1" }));
    expect(single.operation!.frames[0].secondary).toBeUndefined();
    const dual = tick(updateOrder(state, "A-01", { target: "S1", secondary: "S2" }));
    const recalled = recall(dual).operation!.frames[0];
    expect([recalled.target, recalled.secondary]).toEqual([undefined, undefined]);
    expect(recalled.flight?.aircraft.payloadRemaining).toBe(2);
  });

  it("自动从同一基地再次出动，完成多耐久目标后回收并发放一次奖励", () => {
    const initial = start(freshCampaign(), "survey", ["A-01"]);
    let state = initial;
    let observedSecondSortie = false;
    let standbyStayedReady = true;
    for (let i = 0; i < 35000 && state.operation; i += 1) {
      const operation = state.operation;
      standbyStayedReady &&= operation.frames.slice(1).every((frame) => frame.phase === "ready");
      observedSecondSortie ||= operation.frames[0].sorties > 1;
      state = tick(state);
    }
    expect(standbyStayedReady).toBe(true);
    expect(observedSecondSortie).toBe(true);
    expect(state.result).toMatchObject({ success: true, recoveries: 4, losses: 0 });
    expect(state.quality).toBe(70);
    expect(available(state, "survey")).toBe(false);
    expect(initial.operation?.frames[0].sorties).toBe(0);
  });

  it("默认双机在真实时间步分配不同目标并完成首关", () => {
    let state = tick(start(freshCampaign(), "survey", ["A-01", "A-02"]));
    expect(state.operation?.frames.slice(0, 2).map(({ target }) => target)).toEqual(["S1", "S2"]);
    for (let i = 0; i < 35000 && state.operation; i += 1) state = tick(state);
    expect(state.result).toMatchObject({ success: true, recoveries: 3, losses: 1 });
  });

  it("侦察到达 100% 后自动开启全景，并能验证另一条保障奖励与终局", () => {
    const survey = settle(start(freshCampaign(), "survey", frameIds));
    const intel = settle(start(survey, "fusion", frameIds));
    expect(intel).toMatchObject({ quality: 100, fullView: true });
    const service = settle(start(intel, "service", frameIds));
    expect(service.bays).toBe(2);
    expect(settle(start(service, "final", frameIds)).completed).toContain("final");
  });

  it("召回取消后续自动出动，等在空飞机落地再结算", () => {
    const initial = tick(start(freshCampaign(), "survey", ["A-01", "A-02"]));
    const assigned = updateOrder(initial, "A-03", { repeat: true, target: "S2" });
    const returning = recall(assigned);
    expect(returning.operation?.frames.map((frame) => frame.phase)).toEqual(["returning", "returning", "ready", "ready"]);
    expect(settle(returning).result).toMatchObject({ success: false, recoveries: 2 });
  });

  it("全部飞机损失时结束任务，保留同一节点的重试机会", () => {
    const initial = start(freshCampaign(), "survey", frameIds);
    const lost: State = { ...initial, operation: {
      ...initial.operation!, frames: initial.operation!.frames.map((frame) => ({ ...frame, phase: "lost" })),
    } };
    const finished = tick(lost, 0.25);
    expect(finished.result).toMatchObject({ success: false, losses: 4 });
    expect(available(finished, "survey")).toBe(true);
  });

  it("兼容二版已投弹架次，恢复航程、返航状态且不补弹", () => {
    const state = tick(start(freshCampaign(), "survey", ["A-01"]));
    const op = state.operation!;
    const [first, ...others] = op.frames;
    const { model: _model, payloadRemaining: _payload, ...base } = first.flight!.aircraft;
    const flight = { ...first.flight, fired: true, aircraft: { ...base, fuelRemaining: 680, fuelCapacity: 2000 } };
    const frames = [{ ...first, phase: "returning", flight }, ...others];
    const restored = restoreCampaign({ ...state, operation: { ...op, frames } }, 2)!;
    const frame = tick(restored).operation!.frames[0];
    expect(frame.phase).toBe("returning");
    expect(frame.flight?.aircraft).toMatchObject({ model: "F35A", payloadRemaining: 0, fuelCapacity: 2000 });
    expect(frame.flight?.aircraft.fuelRemaining).toBeLessThanOrEqual(680);
    expect(frame.flight).not.toHaveProperty("fired");
  });

  it("旧版在空存档保留目标进度，转换当前坐标与回收点", () => {
    const state = start(freshCampaign(), "survey", ["A-01"]);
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
