import { describe, expect, it } from "vitest";
import { missionTerrain, terrainFactor, terrainFor } from "./terrain";
import { estimateShadow, visibleSites } from "./shadow";
import { calculateDetectionFactors } from "./detectionModel";
import { createRun, gameReducer } from "../game/gameReducer";
import { loadRunProgress, saveRunProgress } from "../game/gamePersistence";
import { RUN_SAVE_KEY as classicKey } from "../../../tactical/src/game/gamePersistence";

const ridge = { elevation: (x: number) => Math.max(0, 22 - Math.abs(x - 100)) };
const west = { x: 0, y: 50 }, east = { x: 200, y: 50 };
const valley = { x: 150, y: 50 };

describe("二代高程与遮蔽", () => {
  it("山脊两侧遮蔽互换，山顶暴露，平地不衰减", () => {
    expect(terrainFactor(ridge, west, valley)).toBe(.3);
    expect(terrainFactor(ridge, east, valley)).toBe(1);
    expect(terrainFactor(ridge, east, { x: 50, y: 50 })).toBe(.3);
    expect(terrainFactor(ridge, west, { x: 100, y: 50 })).toBe(1);
    expect(terrainFactor({ elevation: () => 5 }, west, valley)).toBe(1);
  });

  it("传感器按站点和飞机位置衰减，保留非零探测概率", () => {
    const m = createRun().currentMission!;
    const radar = { ...m.radars[0], position: west, sweepAngleDegrees: 90, range: 500 };
    const plane = { ...m.aircraft, position: valley, headingDegrees: 90 };
    const clear = calculateDetectionFactors(radar, plane, { elevation: () => 0 }, [], 0);
    const masked = calculateDetectionFactors(radar, plane, ridge, [], 0);
    expect(masked.probability).toBeGreaterThan(0);
    expect(masked.probability).toBeCloseTo(clear.probability * .3);
  });

  it("同种子在缓存淘汰后复现，整幅地表包含边界均可采样", () => {
    const first = terrainFor("A");
    for (let i = 0; i < 8; i++) terrainFor(String(i));
    const next = terrainFor("A");
    expect(first).not.toBe(next);
    expect(first.elevation(0, 0)).not.toBe(terrainFor("B").elevation(0, 0));
    for (let i = 0; i <= 1000; i += 50) {
      expect(Number.isFinite(next.elevation(i, 1000 - i))).toBe(true);
      expect(next.elevation(i, 1000 - i)).toBe(first.elevation(i, 1000 - i));
    }
  });

  it("有限情报不读取真实雷达，误差与未知范围不伪装成可靠遮蔽", () => {
    const m = createRun().currentMission!;
    const report = { ...m.radarIntel[0], estimatedPosition: west, estimatedRange: 400, positionErrorRadius: 0 };
    const view = { radarIntel: [report, { ...report, radarId: "hidden", estimatedPosition: undefined }],
      get radars(): never { throw Error("读取了真实位置"); } };
    const sites = visibleSites(view, false);
    expect(sites).toHaveLength(1);
    expect(estimateShadow(ridge, sites[0])(valley)).toBe("masked");
    expect(estimateShadow(ridge, { ...sites[0], position: { x: 70, y: 0 }, radius: 50 })(valley)).toBe("uncertain");
    expect(estimateShadow(ridge, { ...sites[0], range: undefined })(valley)).toBe("outside");
    expect(visibleSites(m, true)[0].position).toEqual(m.radars[0].position);
  });

  it("规划、启动、恢复和预览使用同一战场，第一代进度不变", () => {
    localStorage.setItem(classicKey, "classic");
    let run = createRun("GEN2");
    const mission = run.currentMission!;
    expect(mission.terrain).toEqual([]);
    const planned = missionTerrain(mission);
    expect(planned.sampleStep).toBe(1);
    run = gameReducer(run, { type: "SELECT_CAMPAIGN_NODE", nodeId: run.campaign.nodes[0].id });
    run = gameReducer(run, { type: "ADD_WAYPOINT", position: mission.target.position });
    run = gameReducer(run, { type: "START" });
    for (let i = 0; i < 60; i++) run = gameReducer(run, { type: "TICK", deltaSeconds: 1 / 60 });
    expect(run.currentMission?.elapsedMs).toBeCloseTo(1000);
    saveRunProgress(run);
    const loaded = loadRunProgress()!;
    expect(loaded.currentMission?.seed).toBe(mission.seed);
    expect(loaded.currentMission).toMatchObject({ terrainVersion: "km-2" });
    expect(missionTerrain(loaded.currentMission!)).toBe(planned);
    expect(loaded.currentMission?.route).toEqual(run.currentMission!.route);
    expect(loaded.currentMission?.status).toBe("RUNNING");
    expect(localStorage.getItem(classicKey)).toBe("classic");
  });

  it("完成打击并撤离后保留复盘，跨节点恢复不覆盖原地表", () => {
    let run = createRun("REPLAY");
    const m = run.currentMission!;
    const start = m.aircraft.position;
    const area = { x: start.x + 4, y: start.y - 5, width: 10, height: 10 };
    run.currentMission = { ...m, target: { ...m.target, position: start }, extractionArea: area };
    run = gameReducer(run, { type: "ADD_WAYPOINT", position: { x: start.x + 10, y: start.y } });
    run = gameReducer(run, { type: "START" });
    for (let i = 0; i < 150; i++) run = gameReducer(run, { type: "TICK", deltaSeconds: 1 / 60 });
    expect(run.currentMission?.status).toBe("SUCCESS");
    const id = run.campaign.currentNodeId!;
    run = gameReducer(run, { type: "RETURN_CAMPAIGN" });
    const next = run.campaign.nodes.find(n => n.layer === 1 && n.status === "AVAILABLE")!;
    run = gameReducer(run, { type: "SELECT_CAMPAIGN_NODE", nodeId: next.id });
    saveRunProgress(run);
    const loaded = loadRunProgress()!;
    expect(loaded.currentMission?.seed).not.toBe(m.seed);
    expect(loaded.missionDebriefs[id].mission.seed).toBe(m.seed);
    expect(missionTerrain(loaded.missionDebriefs[id].mission)).toBe(missionTerrain(m));
    expect(loaded.missionDebriefs[id].mission.target.destroyed).toBe(true);
  });
});

it("旧版同一行动代码的山地与河谷分开缓存，机群重复取用同一地表", () => {
  const valley = terrainFor("FIELD", "F-35A");
  expect(valley).toBe(terrainFor("FIELD", "F-35A"));
  expect(valley.elevation(500, 500)).not.toBe(terrainFor("FIELD").elevation(500, 500));
  for (const y of [0, 200, 500, 800, 1000]) {
    const heights = Array.from({ length: 251 }, (_, i) => valley.elevation(i * 4, y));
    expect(Math.min(...heights)).toBeLessThan(7);
    expect(Math.max(...heights)).toBeGreaterThan(20);
  }
});

it("两代山地战役分别保存，第三代不回退读取第二代", () => {
  localStorage.removeItem("f117-tactical-command-system-v3:run:v1");
  saveRunProgress(createRun("RIDGE"));
  expect(loadRunProgress(3)).toBeUndefined();
  saveRunProgress(createRun("ORBIT"), 3);
  expect(loadRunProgress()?.seed).toBe("RIDGE");
  expect(loadRunProgress(3)?.seed).toBe("ORBIT");
});
