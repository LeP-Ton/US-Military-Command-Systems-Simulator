// 在探索工作树根目录运行 node scripts/compare-campaigns.mjs 64 5 > .temp/trials.jsonl
// 由 esbuild 在内存中为两代传感器添加计数器，游戏文件、存档与发布入口均不变。
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";

const requireRoot = createRequire(process.cwd() + "/package.json");
const { build } = requireRoot("esbuild");
const count = Number(process.argv[2] ?? 64);
const threads = Number(process.argv[3] ?? 5);
const offset = Number(process.argv[4] ?? 0);
const modes = (process.argv[5] ?? "classic,contours,flat,flatClassic,preview,reports").split(",");
// 第六个参数可选。传入机队补充方案后，只比较二代 F-35A，默认实验仍覆盖两代。
const policies = process.argv[6]?.split(",");
if (policies) {
  assert(modes.every(m => ["contours", "preview", "reports"].includes(m)));
  assert(policies.every(p => ["full", "carry", "floor2", "floor3", "plus1"].includes(p)));
}
assert([count, threads, offset].every(Number.isInteger) && count > 0 && threads > 0 && offset >= 0);
assert(modes.every(m => ["classic", "contours", "flat", "flatClassic", "preview", "reports"].includes(m)));

function instrument() {
  const matches = [];
  return {
    name: "trial-observer",
    setup(b) {
      b.onLoad({ filter: /\/domain\/(detectionModel|radarSensor)\.ts$/ }, ({ path }) => {
        const source = readFileSync(path, "utf8");
        const sensor = path.endsWith("radarSensor.ts");
        const anchor = sensor ? "if (random.next() < detectionProbability) {" : "const probability = Math.min(";
        assert.equal(source.split(anchor).length, 2);
        if (!sensor) assert.equal(source.split("const terrainFactor =").length, 2);
        matches.push(path);
        const contents = sensor
          ? source.replace(anchor, `
            const draw = random.next();
            if (factors.probability > 0) {
              // 同一次扫描复用实际抽签。只做局部计数，不把反事实接触送回敌方决策。
              const m = globalThis.counters;
              const raw = gameConfig.radar.baseDetectionProbability * profile.detectionProbabilityMultiplier
                * factors.distance * factors.aspect * factors.weather * factors.beam;
              const bare = Math.min(0.95, raw) * aircraftProfiles[model].radarDetectionMultiplier;
              m.scans++;
              if (factors.terrain < 1) m.covered++;
              m.bare += bare;
              m.effective += detectionProbability;
              if (draw < detectionProbability) m.contacts++;
              if (draw < bare && draw >= detectionProbability) m.prevented++;
            }
            if (draw < detectionProbability) {`)
          : source.replace("const terrainFactor =", "let terrainFactor =")
            .replace(anchor, "if (globalThis.flat) terrainFactor = 1; " + anchor);
        return { contents, loader: "ts" };
      });
      b.onEnd(() => assert.equal(new Set(matches).size, 4));
    },
  };
}

// 此函数在隔离线程执行。通过固定相同关卡顺序和同一套航点编辑命令做配对比较。
function simulate(job, solo, fleet, dt, preview, cache) {
  const { seed, model, mode, index, policy } = job;
  globalThis.flat = mode === "flat" || mode === "flatClassic";
  const classic = mode === "classic" || mode === "flatClassic";
  const single = model === "F117";
  const api = (single ? solo : fleet)[Number(!classic)];
  const ensure = (truth, msg) => { if (!truth) throw Error(seed + " " + msg); };
  let state = single ? api.createRun(seed) : api.freshCampaign(seed);
  let roster = policy && api.frameIds;
  const attempts = [];
  let cleared = 0;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // 主对照的重试只按起终点加一处折点，不读敌方位置或扫描时序。
  function bend(a, b) {
    const d = Math.max(1, dist(a, b));
    const limit = n => Math.max(20, Math.min(980, n));
    const offset = Math.min(110, d * .23);
    return { x: limit((a.x + b.x) / 2 + offset * (b.y - a.y) / d),
      y: limit((a.y + b.y) / 2 - offset * (b.x - a.x) / d) };
  }
  // 附加样本：只使用界面报告和二代同一套遮蔽分档。在短折线和原航段中按读图评分选路。
  function planner(field, m) {
    if (mode !== "preview" && mode !== "reports") return;
    const surface = preview.missionTerrain(field, single ? "F-117" : "F-35A");
    const sites = preview.visibleSites(field, false).filter(s => s.range);
    const layers = sites.map(s => mode === "reports"
      ? p => (dist(p, s.position) <= s.range ? "clear" : "outside")
      : preview.estimateShadow(surface, s));
    m.reports = sites.length;
    m.adjusted = 0;
    function score(a, b) {
      const length = dist(a, b), n = Math.ceil(length / 12);
      let cost = 0;
      for (let i = 0; i < n; i++) {
        const t = (i + .5) / n;
        const point = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
        for (const layer of layers) {
          const kind = layer(point);
          cost += { outside: 0, clear: 1, uncertain: .75, masked: .4 }[kind];
        }
      }
      return length * (.23 + cost / Math.max(1, n));
    }
    return (a, b, budget) => {
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ref = bend(a, b);
      const order = m.retry ? [-1.65, 1.65, -.65, .65] : [0, -1, 1, -2, 2];
      const options = order.map(k => {
        const p = { x: middle.x + (ref.x - middle.x) * k, y: middle.y + (ref.y - middle.y) * k };
        if (!k) return { p: null, cost: score(a, b) };
        if (p.x < 0 || p.y < 0 || p.x > 1000 || p.y > 1000 || dist(a, p) + dist(p, b) > budget) return;
        return { p, cost: score(a, p) + score(p, b) };
      }).filter(Boolean).sort((u,v) => u.cost - v.cost);
      const choice = options[0]?.p;
      if (choice) m.adjusted++;
      return choice;
    };
  }
  function flySolo(node, m) {
    const act = action => { state = api.gameReducer(state, action); };
    act({ type: "SELECT_CAMPAIGN_NODE", nodeId: node.id });
    const field = state.currentMission;
    ensure(field.status === "PLANNING" && state.campaign.currentNodeId === node.id, "单机节点错误");
    m.field = field.seed;
    const area = field.extractionArea;
    const target = field.target.position, exit = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
    const choose = planner(field, m);
    const spare = (1990 - dist(field.aircraft.position, target) - dist(target, exit)) / 2;
    const path = choose ? [choose(field.aircraft.position, target, dist(field.aircraft.position, target) + spare),
      target, choose(target, exit, dist(target, exit) + spare), exit].filter(Boolean) : m.retry ? [bend(field.aircraft.position, target), target, bend(target, exit), exit] : [target, exit];
    for (const position of path) act({ type: "ADD_WAYPOINT", position });
    act({ type: "START" });
    m.sorties = 1;
    while (state.currentMission.status === "RUNNING") {
      ensure(++m.steps < 900 / dt, "单机超时");
      act({ type: "TICK", deltaSeconds: dt });
    }
    const result = state.currentMission;
    m.win = result.status === "SUCCESS";
    m.reason = result.events.findLast(e => e.type === "MISSION_FAILED")?.data.reason ?? "";
    m.lost = Number(m.reason === "AIRCRAFT_DESTROYED") + Number(m.reason === "FUEL_EXHAUSTED");
    m.fuel = Number(m.reason === "FUEL_EXHAUSTED");
    m.recovered = Number(m.win);
    ensure(m.win || m.reason, "单机未结算");
    act({ type: "RETURN_CAMPAIGN" });
  }
  function flyFleet(node, m) {
    // 补一架直接走正式战役。其他实验只替换编制，无参数时两代都按满编对照。
    if (!classic && policy !== "plus1") state = { ...state, roster: roster || api.frameIds };
    state = api.prepare(state, node.id);
    ensure(state.operation?.mission === node.id, "机群节点错误");
    if (policy) {
      m.start = state.operation.frames.map(f => f.id);
      ensure(m.start.join() === roster.join() && m.start.length > 0, "开局编制错误");
    }
    m.field = state.operation.battlefield.seed;
    const choose = planner(state.operation.battlefield, m);
    while (state.operation) {
      const op = state.operation;
      const targets = api.objectiveView(op).filter(t => !t.destroyed);
      ensure(targets.length && ++m.waves <= 12, "机群出动异常");
      const add = (id, position) => { state = api.editRoute(state, id, { type: "ADD_WAYPOINT", position }); };
      // 按机号轮换目标顺序，每架飞至最多两个不同的有效目标，返回后按剩余目标再派。
      let rank = 0;
      for (const f of op.frames) {
        if (f.phase !== "ready") continue;
        for (let i = api.planFor(f).waypoints.length - 2; i > 0; i--)
          state = api.editRoute(state, f.id, { type: "REMOVE_WAYPOINT", index: i });
        const start = (rank++ + m.retry + m.waves - 1) % targets.length;
        const a = targets[start].point, b = targets[(start + 1) % targets.length].point;
        if (choose) {
          const dual = targets.length > 1 && dist(op.origin, a) + dist(a, b) + dist(b, op.origin) <= 2590;
          const last = dual ? b : a;
          const spare = (2590 - dist(op.origin, a) - (dual ? dist(a, b) : 0) - dist(last, op.origin)) / 2;
          const path = [choose(op.origin, a, dist(op.origin, a) + spare), a, dual ? b : null,
            choose(last, op.origin, dist(last, op.origin) + spare)].filter(Boolean);
          for (const p of path) add(f.id, p);
          continue;
        }
        const via = m.retry ? bend(op.origin, a) : op.origin;
        if (m.retry) add(f.id, via);
        add(f.id, a);
        if (targets.length > 1 && dist(op.origin, via) + dist(via, a) + dist(a, b) + dist(b, op.origin) <= 2590) add(f.id, b);
      }
      state = api.confirmRoutes(state);
      const deployed = state.operation.frames.filter(f => f.flight).length;
      ensure(deployed > 0, "未起飞");
      m.sorties += deployed;
      while (state.operation?.frames.some(f => f.flight)) {
        ensure(++m.steps < 6000 / dt, "机群超时");
        state = api.tick(state);
      }
    }
    m.win = state.result.success;
    m.lost = state.result.losses;
    m.recovered = state.result.recoveries;
    const snap = state.result.snapshot ?? state.debriefs[node.id];
    if (policy) {
      m.end = snap.frames.filter(f => f.phase !== "lost").map(f => f.id);
      m.destroyedAll = Object.values(snap.integrity).every(n => n <= 0);
      ensure(m.start.length - m.lost === m.end.length, "编制与损失不符");
      ensure(m.win === m.destroyedAll, "任务判定错误");
    }
    m.fuel = snap.frames.filter(f => f.phase === "lost" && f.parked.fuelRemaining <= 0).length;
    ensure(m.sorties === m.lost + m.recovered, "回收与损失不守恒");
  }
  for (let stage = 0; stage < 4; stage++) {
    const branch = stage === 3 ? 0 : (index >> stage) & 1;
    const nodes = single ? state.campaign.nodes : api.networkFor(state).nodes;
    const node = nodes.filter(n => n.layer === stage)[branch];
    ensure(node.status === "AVAILABLE", "缺少可执行节点");
    for (let retry = 0; retry < 2; retry++) {
      const m = globalThis.counters = { stage, node: node.id, type: node.type, retry,
        steps: 0, waves: 0, sorties: 0, scans: 0, covered: 0, contacts: 0, prevented: 0, bare: 0, effective: 0 };
      if (!policy) {
        if (single) flySolo(node, m); else flyFleet(node, m);
      } else {
        // 仅在同一代码、规划方式和节点路径内复用相同编制的尝试。游戏从已完成节点派生收益。
        const key = [node.id, retry, ...roster].join("/");
        const prior = cache.get(key);
        if (prior) {
          Object.assign(m, prior.attempt);
          state = { ...prior.state, debriefs: { ...state.debriefs,
            ...(m.win ? { [node.id]: prior.state.debriefs[node.id] } : {}) } };
        } else {
          flyFleet(node, m);
          cache.set(key, { attempt: m, state });
        }
        // 失败只消耗重试机会，成功才更新下一关的编制。补充按原机号顺序填空。
        if (m.win) {
          const n = m.end.length;
          const required = { full: 4, carry: n, floor2: Math.max(2, n),
            floor3: Math.max(3, n), plus1: Math.min(4, n + 1) }[policy];
          const extra = api.frameIds.filter(id => !m.end.includes(id)).slice(0, required - n);
          roster = api.frameIds.filter(id => m.end.includes(id) || extra.includes(id));
        }
        if (policy === "plus1") ensure(state.roster.join() === roster.join(), "正式编制与模拟预期不符");
      }
      ensure(m.scans >= m.covered && m.effective <= m.bare + 1e-7, "计数异常");
      attempts.push(m);
      if (m.win) { cleared++; break; }
    }
    // 纯继承对照组没有增援，若全损过关就无法执行下一关。
    if (cleared !== stage + 1 || roster?.length === 0) break;
  }
  ensure((cleared === 4) === (single ? state.status === "VICTORY" : state.completed.includes("final")), "胜利状态不符");
  return { ...job, ...(single ? {} : { victoryRule: "objectives" }), cleared, attempts };
}

const runner = `
  import { parentPort } from "node:worker_threads";
  import { createRun } from "./packages/tactical/src/domain/factories";
  import { gameReducer } from "./packages/tactical/src/game/gameReducer";
  import * as solo2 from "./packages/tactical-v2/src/game/gameReducer";
  import * as fleet1 from "./apps/usaf/f35a/tactical-command/src/game";
  import * as fleet2 from "./apps/usaf/f35a/tactical-command-v2/src/game";
  import * as shadow from "./packages/tactical-v2/src/domain/shadow";
  import { missionTerrain } from "./packages/tactical-v2/src/domain/terrain";
  import { simulationStepSeconds } from "@usaf/tactical";
  const simulate = ${simulate.toString()};
  parentPort.on("message", ({ policies, ...job }) => {
    const cache = new Map();
    const run = trial => simulate(trial, [{ createRun, gameReducer }, solo2], [fleet1, fleet2],
      simulationStepSeconds, { ...shadow, missionTerrain }, cache);
    parentPort.postMessage(policies ? policies.map(policy => run({ ...job, policy })) : [run(job)]);
  });
`;
const bundle = await build({ stdin: { contents: runner, resolveDir: process.cwd() }, bundle: true, write: false,
  platform: "node", format: "cjs", loader: { ".png": "dataurl" }, jsx: "automatic",
  define: { "import.meta.env.DEV": "false" }, plugins: [instrument()] });
const queue = [];
for (let i = offset; i < offset + count; i++) {
  const seed = i ? "CAP-" + String(i).padStart(3, "0") : "LIGHTNING";
  for (const model of policies ? ["F35A"] : ["F117", "F35A"]) {
    for (const mode of modes) queue.push({ index: i, seed, model, mode, policies });
  }
}
for (let i = 0; i < threads; i++) {
  const worker = new Worker(bundle.outputFiles[0].text, { eval: true });
  const next = () => queue.length ? worker.postMessage(queue.shift()) : worker.terminate();
  worker.on("message", rows => { for (const row of rows) console.log(JSON.stringify(row)); next(); });
  next();
}
