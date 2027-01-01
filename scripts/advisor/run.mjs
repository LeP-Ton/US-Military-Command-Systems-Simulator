// 在仓库根目录执行 node scripts/advisor/run.mjs 6 > results.jsonl
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const threads = Number(process.argv[2] ?? 4);
assert(Number.isInteger(threads) && threads > 0);
const cases = JSON.parse(readFileSync(new URL("cases.json", import.meta.url)));
assert.equal(new Set(cases.map((c) => c.seed)).size, 128);
const queue = cases.slice(0, Number(process.argv[3] ?? cases.length));
// 可选的旧版源码快照只在打包时替换对应模块，避免切换工作树。
const snapshot = process.env.ADVISOR_SNAPSHOT;
const options = {
  entryPoints: ["scripts/advisor/trial.mjs"],
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  define: { "import.meta.env.DEV": "false" },
  loader: { ".png": "dataurl" },
  plugins: snapshot
    ? [
        {
          name: "advisor-snapshot",
          setup(b) {
            b.onLoad({ filter: /\/(adviceState|recommend|useGameController)\.ts$/ }, ({ path }) => {
              if (!path.includes("/tactical-v3/src/advisor/") && !path.includes("/tactical-v2/src/game/")) return;
              return { contents: readFileSync(resolve(snapshot, path.split("/").pop()), "utf8"), loader: "ts" };
            });
          },
        },
      ]
    : [],
};
const code = (await build(options)).outputFiles[0].text;
for (let i = 0; i < Math.min(threads, cases.length); i++) {
  const worker = new Worker(code, { eval: true });
  function next() {
    if (queue.length) worker.postMessage({ ...queue.shift(), legacy: !!snapshot });
    else worker.terminate();
  }
  worker.on("message", (row) => {
    console.log(JSON.stringify(row));
    next();
  });
  next();
}
