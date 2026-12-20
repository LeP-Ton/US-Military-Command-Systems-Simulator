import { getIntelAccessTier, hasTotalIntel, missionEffectKey, missionPreview, missionTypes } from "@usaf/tactical";
import { describe, expect, it } from "vitest";
import { available, frameIds, freshCampaign, networkFor, missionSeed, prepare, previewOperation, recall, enemyFor, serviceBays, serviceTime, restoreCampaign, start, tick, updateOrder } from "./game";
import type { State } from "./game";

function settle(initial: State): State {
  let state = initial;
  for (let i = 0; i < 14000 && state.operation; i += 1) state = tick(state, 0.25);
  expect(state.operation).toBeNull();
  return state;
}

describe("F-35A 机队战役", () => {
  it("自动从同一基地再次出动，完成多耐久目标后回收并只结算一次任务影响", () => {
    const initial = start(freshCampaign(), "survey", ["A-01"]);
    let state = initial;
    let observedSecondSortie = false;
    for (let i = 0; i < 12000 && state.operation; i += 1) {
      const operation = state.operation;
      expect(operation.frames.slice(1).every((frame) => frame.phase === "ready")).toBe(true);
      observedSecondSortie ||= operation.frames[0].sorties > 1;
      state = tick(state, 0.25);
    }
    expect(observedSecondSortie).toBe(true);
    expect(state.result).toMatchObject({ success: true, recoveries: 4, losses: 0 });
    expect(getIntelAccessTier(networkFor(state))).toBe(1);
    expect(available(state, "survey")).toBe(false);
    expect(initial.operation?.frames[0].sorties).toBe(0);
  });

  it("默认双机在真实时间步分配不同目标并完成首关", () => {
    let state = tick(start(freshCampaign(), "survey", ["A-01", "A-02"]));
    expect(state.operation?.frames.slice(0, 2).map(({ target }) => target)).toEqual(["S1", "S2"]);
    for (let i = 0; i < 35000 && state.operation; i += 1) state = tick(state);
    expect(state.result).toMatchObject({ success: true, recoveries: 4, losses: 0 });
  });

  it("两次情报任务开启全景，压制和打击影响终局战场，完整战役能够结算", () => {
    const first = settle(start(freshCampaign(), "survey", frameIds));
    const defense = settle(start(first, "service", frameIds));
    expect(getIntelAccessTier(networkFor(defense))).toBe(1);
    expect(enemyFor(defense).radarCoverageModifier).toBeCloseTo(0.9);
    const intel = settle(start(defense, "fusion", frameIds));
    expect(getIntelAccessTier(networkFor(intel))).toBe(2);
    expect(intel.fullView).toBe(true);
    expect(prepare({ ...intel, fullView: false }, "screen").fullView).toBe(true);
    expect(start(intel, "final")).toBe(intel);
    const strike = settle(start(intel, "screen", frameIds));
    const final = start(strike, "final", frameIds);
    expect(final.operation?.battlefield.radarScanRateModifier).toBeCloseTo(0.7 * 0.9);
    expect(settle(final).completed).toEqual(["survey", "service", "fusion", "screen", "final"]);
  });

  it("失败不生效，改选后仅改变敌方扫描，席位和整备时间固定", () => {
    const initial = freshCampaign();
    expect(networkFor(initial).nodes).toHaveLength(10);
    expect(start(initial, "service")).toBe(initial);
    const failed = settle(recall(start(initial, "survey")));
    expect(getIntelAccessTier(networkFor(failed))).toBe(0);
    expect(enemyFor(failed)).toEqual(enemyFor(initial));
    const strike = settle(start(failed, "turnaround", frameIds));
    expect(networkFor(strike).nodes[0].status).toBe("EXPIRED");
    expect(enemyFor(strike).radarScanRateModifier).toBeCloseTo(0.9);
    expect(start(strike, "survey")).toBe(strike);
    const next = start(strike, "service");
    next.operation!.frames[0].phase = "waiting";
    next.operation!.frames[1].phase = "waiting";
    const queue = tick(next).operation!.frames;
    expect(serviceTime).toBe(20);
    expect(serviceBays).toBe(1);
    expect(queue[0]).toMatchObject({ phase: "servicing", remaining: 20 });
    expect(queue[1].phase).toBe("waiting");
  });

  it("两次指挥打击达到共同下限，长机单次命中只扣一点耐久", () => {
    const state = freshCampaign();
    state.completed = ["survey", "relay", "fusion", "payload"];
    let final = start(state, "final", ["A-01"]);
    expect(final.operation?.battlefield.commanderCoordinationModifier).toBeCloseTo(0.45);
    for (let i = 0; i < 1600 && final.operation?.integrity.F1 === 3; i++) final = tick(final, 0.25);
    expect(final.operation?.integrity.F1).toBe(2);
  });

  it("旧战役的阶段顺序、情报和当前任务可延续，旧升级不再改变整备", () => {
    const old = { ...freshCampaign(), effectVersion: undefined, completed: ["survey", "fusion"], bays: 2, quality: 100 };
    const resumed = restoreCampaign(old, 2)!;
    expect(available(resumed, "service")).toBe(true);
    expect(available(resumed, "fusion")).toBe(false);
    expect(getIntelAccessTier(networkFor(resumed))).toBe(2);
    expect(resumed).not.toHaveProperty("quality");
    expect(available(resumed, "final")).toBe(false);
    expect(restoreCampaign(JSON.parse(JSON.stringify(resumed)), 2)?.legacyStages).toEqual(resumed.legacyStages);
  });

  it("新战役沿用五类公共任务，只有 A-01 和 A-05 提供情报权限", () => {
    const { nodes } = networkFor(freshCampaign());
    expect(new Set(nodes.map((node) => node.type))).toEqual(new Set(missionTypes));
    expect(nodes.filter((node) => node.type === "INTEL").map((node) => node.code)).toEqual(["A-01", "A-05"]);
  });

  it("锁定任务可按当前权限只读预览，预览不能解锁或启动行动", () => {
    const state = freshCampaign();
    const preview = previewOperation(state, "fusion");
    expect(preview.frames.every((frame) => !frame.order.repeat)).toBe(true);
    expect(state.operation).toBeNull();
    expect(start(state, "fusion")).toBe(state);
    state.completed = ["survey"];
    const confirmed = previewOperation(state, "fusion");
    expect(confirmed.battlefield.radars).toEqual(preview.battlefield.radars);
    expect(confirmed.battlefield.radarIntel.every((report) => report.level === "CONFIRMED")).toBe(true);
    expect(start(state, "fusion")).toBe(state);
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
    const running = start(state, "fusion");
    running.operation!.recoveries = 1;
    running.operation!.integrity = { V1: 0, V2: 0 };
    const done = tick(running);
    const tier = getIntelAccessTier(networkFor(done));
    expect(tier).toBe(1);
    expect(hasTotalIntel(tier)).toBe(false);
    expect(done.fullView).toBe(false);
    const field = prepare(done, "screen").operation!.battlefield;
    expect(missionPreview(missionSeed(done.seed, "screen"))).toEqual({
      radarDensity: field.radars.length, weather: field.weather.map((cell) => cell.kind).join(" + "),
    });
    expect(field.radarIntel).toHaveLength(field.radars.length);
    for (const radar of field.radars) {
      expect(field.radarIntel.find((item) => item.radarId === radar.id)).toMatchObject({
        radarType: radar.type, level: "CONFIRMED", estimatedPosition: radar.position, positionErrorRadius: 0,
      });
    }
  });

  it("迁移在途百分比旧档时只更新情报，伪高百分比和旧开关都不能越权", () => {
    const active = tick(start(freshCampaign(), "survey"));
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
