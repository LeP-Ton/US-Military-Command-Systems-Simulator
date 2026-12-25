import assert from "node:assert/strict";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { aircraftProfiles, gameConfig } from "@usaf/tactical";
import {
  confirmRoutes, editRoute, freshCampaign, model, objectiveView, planFor, prepare, tick,
} from "../apps/usaf/f35a/tactical-command/src/game";

// 每轮等全部在空飞机返回或损失，再模拟玩家清除旧航点、绘制直线航段、确认一次。
// 优先处理未分配耐久最高的目标。第二航点不得与第一航点重复。
function planWave(state, count, dual) {
  const op = state.operation;
  const demand = { ...op.integrity };
  const targets = objectiveView(op);
  for (const frame of op.frames.slice(0, count)) {
    if (frame.phase !== "ready") continue;
    for (let i = planFor(frame).waypoints.length - 2; i > 0; i--) {
      state = editRoute(state, frame.id, { type: "REMOVE_WAYPOINT", index: i });
    }
    const chosen = new Set();
    for (let slot = 0; slot < (dual ? 2 : 1); slot++) {
      const target = targets.filter(({ id }) => demand[id] > 0 && !chosen.has(id))
        .sort((a, b) => demand[b.id] - demand[a.id])[0];
      if (!target) break;
      chosen.add(target.id);
      demand[target.id]--;
      state = editRoute(state, frame.id, { type: "ADD_WAYPOINT", position: target.point });
    }
  }
  return confirmRoutes(state);
}

function simulate({ seed, mission, count, mode }) {
  // 仅在本次模拟进程内切换载弹上限，不写入游戏配置或存档。
  const capacity = mode === "one" ? 1 : 2;
  aircraftProfiles[model].maxPayload = capacity;
  const campaign = freshCampaign(seed);
  if (mission === "final") campaign.completed = ["survey", "service", "fusion"];
  let state = prepare(campaign, mission);
  assert.equal(state.operation?.mission, mission);
  let steps = 0, waves = 0, sorties = 0, spent = 0, unused = 0, doubles = 0;
  while (state.operation && state.operation.frames.slice(0, count).some((f) => f.phase === "ready")) {
    state = planWave(state, count, mode === "dual");
    const deployed = state.operation.frames.filter((f) => f.flight);
    assert(deployed.length > 0);
    waves++;
    sorties += deployed.length;
    while (state.operation?.frames.some((f) => f.flight)) {
      assert(++steps <= 4800 * gameConfig.loop.stepsPerSecond, "任务超时");
      const before = state.operation;
      state = tick(state);
      const after = state.operation ?? state.result.snapshot ?? state.debriefs[mission];
      for (let index = 0; index < count; index++) {
        const previous = before.frames[index].flight;
        if (!previous) continue;
        const { flight, parked } = after.frames[index];
        const left = (flight?.aircraft ?? parked).payloadRemaining;
        if (left !== previous.aircraft.payloadRemaining) {
          assert.equal(left, previous.aircraft.payloadRemaining - 1);
          assert(left >= 0);
          spent++;
          if (flight) assert.equal(new Set(flight.attackedTargetIds).size, capacity - left);
        }
        if (!flight) {
          unused += left;
          if (capacity - left === 2) doubles++;
        }
      }
    }
  }
  const snapshot = state.operation ?? state.result.snapshot ?? state.debriefs[mission];
  const losses = snapshot.frames.filter((f) => f.phase === "lost").length;
  assert.equal(sorties, snapshot.recoveries + losses);
  assert.equal(sorties * capacity, spent + unused);
  const outcome = state.result ? (state.result.success ? "win" : "lost") : "reserve";
  return { seed, mission, count, mode, outcome, waves, sorties, losses, spent, doubles, steps };
}

// 先用 esbuild 打包至 .temp 下的 CommonJS 文件，子线程加载同一入口。
if (isMainThread) {
  const size = Number(process.argv[2] ?? 16);
  const threads = Number(process.argv[3] ?? 4);
  assert(Number.isInteger(size) && size > 0 && Number.isInteger(threads) && threads > 0);
  const batches = Array.from({ length: threads }, () => []);
  for (let i = 0; i < size; i++) {
    const seed = i ? "CAP-" + String(i).padStart(3, "0") : "LIGHTNING";
    for (const mission of ["survey", "final"]) for (const count of [2, 4]) {
      for (const mode of ["one", "single", "dual"]) batches[i % threads].push({ seed, mission, count, mode });
    }
  }
  for (const jobs of batches) {
    const worker = new Worker(__filename, { workerData: jobs });
    worker.on("message", (result) => console.log(JSON.stringify(result)));
    worker.on("exit", (code) => { if (code) process.exitCode = 1; });
  }
} else {
  for (const job of workerData) parentPort.postMessage(simulate(job));
}
