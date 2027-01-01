// 两版使用同一分母定义，先校验行动代码、关卡顺序和分支完整性，再做配对汇总。
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const cases = JSON.parse(readFileSync(new URL("cases.json", import.meta.url)));
const [beforePath, afterPath, output] = process.argv.slice(2);
assert(output, "用法：node scripts/advisor/evaluate.mjs 旧版.jsonl 新版.jsonl 输出目录");

function validate(file, legacy) {
  const rows = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const map = new Map(rows.map((r) => [r.seed, r]));
  assert.equal(cases.length, 128);
  assert.equal(new Set(cases.map((c) => c.seed)).size, 128);
  assert.equal(rows.length, 128);
  assert.equal(map.size, 128);
  for (const { seed, region, cohort } of cases) {
    const row = map.get(seed);
    assert(row && row.legacy === legacy && row.region === region && row.cohort === cohort, seed);
    let stage = 0,
      retry = 0;
    for (const t of row.attempts) {
      assert(stage < 4 && t.stage === stage && t.retry === retry && retry < 2, seed);
      if (t.win) {
        stage++;
        retry = 0;
      } else retry++;
      const seen = new Set();
      for (const e of t.offers) {
        assert(e.at - e.shown === 120 && e.skip && !seen.has(e.id), seed);
        if (!legacy) assert.equal(e.cur, e.after);
        if (e.skip.win !== t.win) assert.equal(e.fixed.length, 2);
        seen.add(e.id);
      }
    }
    assert(stage === row.cleared && (stage === 4 || retry === 2), seed);
  }
  return map;
}
const before = validate(beforePath, true),
  after = validate(afterPath, false);
const count = (xs, p) => xs.filter(p).length;
const early = (t, key) => t[key] != null && (t.alert == null || t[key] < t.alert);
const percent = (n, d) => (d ? Number(((100 * n) / d).toFixed(3)) : null);
function summarize(rows) {
  const ts = rows.flatMap((r) => r.attempts);
  const es = ts.flatMap((t) => t.offers.map((e) => ({ ...e, delta: Number(t.win) - Number(e.skip.win) })));
  const wins = count(rows, (r) => r.cleared === 4);
  const losses = count(ts, (t) => ["AIRCRAFT_DESTROYED", "FUEL_EXHAUSTED"].includes(t.reason));
  const warned = ts.filter((t) => t.alert != null);
  const risk = count(ts, (t) => early(t, "risk")),
    gain = count(es, (e) => e.delta === 1),
    loss = count(es, (e) => e.delta === -1);
  return {
    campaigns: rows.length,
    wins,
    clearRate: percent(wins, rows.length),
    sorties: ts.length,
    losses,
    lossRate: percent(losses, ts.length),
    risk,
    riskRate: percent(risk, ts.length),
    warned: warned.length,
    earlyRisk: count(warned, (t) => early(t, "risk")),
    warnedRiskRate: percent(
      count(warned, (t) => early(t, "risk")),
      warned.length,
    ),
    earlyHigh: count(ts, (t) => early(t, "high")),
    earlyPlan: count(ts, (t) => early(t, "hint")),
    preview: count(ts, (t) => t.outlook != null),
    actionable: count(ts, (t) => t.signals > 0),
    noOfferFailed: count(ts, (t) => !t.win && !t.signals),
    signals: ts.reduce((a, t) => a + t.signals, 0),
    accepted: es.length,
    executed: count(es, (e) => e.began != null),
    executionRate: percent(
      count(es, (e) => e.began != null),
      es.length,
    ),
    gain,
    loss,
    unchanged: es.length - gain - loss,
    effectiveness: percent(gain, es.length),
    harmRate: percent(loss, es.length),
    positiveTasks: count(ts, (t) => t.win && t.offers.some((e) => !e.skip.win)),
    negativeTasks: count(ts, (t) => !t.win && t.offers.some((e) => e.skip.win)),
    directGain: count(es, (e) => e.delta === 1 && !e.fixed[0] && e.fixed[1]),
    directLoss: count(es, (e) => e.delta === -1 && e.fixed[0] && !e.fixed[1]),
    lossBeforeExecution: count(es, (e) => e.delta === -1 && e.began == null),
  };
}
function pair(group) {
  const a = group.map((r) => before.get(r.seed)),
    b = group.map((r) => after.get(r.seed));
  return {
    before: summarize(a),
    after: summarize(b),
    gained: group.filter((_, i) => a[i].cleared < 4 && b[i].cleared === 4).map((r) => r.seed),
    lost: group.filter((_, i) => a[i].cleared === 4 && b[i].cleared < 4).map((r) => r.seed),
  };
}
// 同一代码内各关和各条建议相关，以完整战役为单位成对重抽，再计算比率之差。
function intervals() {
  const pairs = cases.map(({ seed }) => [before, after].map((map) => summarize([map.get(seed)])));
  const metrics = {
    clearRate: ["wins", "campaigns"],
    lossRate: ["losses", "sorties"],
    riskRate: ["risk", "sorties"],
    effectiveness: ["gain", "accepted"],
    harmRate: ["loss", "accepted"],
  };
  const samples = Object.fromEntries(Object.keys(metrics).map((key) => [key, []]));
  let state = 20270102;
  for (let i = 0; i < 10000; i++) {
    const draws = pairs.map(() => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return pairs[Math.floor((state / 4294967296) * pairs.length)];
    });
    for (const [key, [n, d]] of Object.entries(metrics)) {
      const rate = (side) =>
        draws.reduce((sum, p) => sum + p[side][n], 0) / draws.reduce((sum, p) => sum + p[side][d], 0);
      samples[key].push(100 * (rate(1) - rate(0)));
    }
  }
  return Object.fromEntries(
    Object.entries(samples).map(([key, values]) => {
      values.sort((a, b) => a - b);
      return [key, [values[249], values[9749]].map((n) => Number(n.toFixed(3)))];
    }),
  );
}
const report = { all: pair(cases), paired95pp: intervals() };
for (const cohort of ["original", "fresh"]) {
  const group = cases.filter((r) => r.cohort === cohort);
  assert.equal(group.length, 64);
  for (const region of new Set(group.map((r) => r.region)))
    assert.equal(
      count(group, (r) => r.region === region),
      8,
    );
  report[cohort] = pair(group);
}
mkdirSync(output, { recursive: true });
writeFileSync(join(output, "summary.json"), JSON.stringify(report, null, 2) + "\n");
const rows = [
  [
    "行动代码",
    "样本",
    "地域",
    ...["优化前", "优化后"].flatMap((s) =>
      ["通关", "损失", "出动", "提前提示", "采纳", "转胜", "转败"].map((k) => s + k),
    ),
  ],
];
const offers = [
  [
    "行动代码",
    "版本",
    "节点",
    "尝试序号",
    "采纳秒",
    "原因",
    "进入建议段",
    "采纳分支任务胜利",
    "拒绝分支任务胜利",
    "建议效果",
    "航段及候选点",
    "冻结后续编辑后复现",
  ],
];
for (const c of cases) {
  const line = [c.seed, c.cohort === "original" ? "原组" : "新增组", c.region];
  for (const data of [before, after]) {
    const row = data.get(c.seed),
      m = summarize([row]);
    line.push(m.wins, m.losses, m.sorties, m.risk, m.accepted, m.gain, m.loss);
    for (const t of row.attempts)
      for (const e of t.offers) {
        offers.push([
          c.seed,
          row.legacy ? "优化前" : "优化后",
          t.node,
          t.retry + 1,
          (e.at / 60).toFixed(2),
          { weather: "天气", coverage: "覆盖", shadow: "遮蔽" }[e.reason],
          Number(e.began != null),
          Number(t.win),
          Number(e.skip.win),
          t.win === e.skip.win ? "胜负不变" : t.win ? "转胜" : "转败",
          e.id,
          e.fixed ? Number(e.fixed[0] === e.skip.win && e.fixed[1] === t.win) : "",
        ]);
      }
  }
  rows.push(line);
}
function quote(value) {
  const field = String(value);
  return /[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field;
}
for (const [name, table] of [
  ["campaigns", rows],
  ["offers", offers],
]) {
  writeFileSync(
    join(output, name + ".csv"),
    "\uFEFF" + table.map((r) => r.map(quote).join(",")).join("\n") + "\n",
  );
}
console.log(report.all);
