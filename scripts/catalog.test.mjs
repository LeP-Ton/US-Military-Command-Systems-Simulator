import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { applications, services, systemPaths } from "../apps/catalog.js";

test("六军种和联合指挥按四级规则定位独立应用", () => {
  assert.deepEqual(Object.keys(services).sort(), ["usa", "usaf", "uscg", "usmc", "usn", "ussf"]);
  assert.equal(systemPaths("joint", { level: "L4" }).source, "apps/joint/command");
  assert.equal(systemPaths("usmc", { level: "L3" }).source, "apps/usmc/command");
  assert.deepEqual(systemPaths("usmc", { level: "L2", equipment: "f35b" }), {
    source: "apps/usmc/f35b/tactical-command", route: "usmc/f35b",
  });
  assert.deepEqual(systemPaths("usaf", { level: "L1", equipment: "f35a", terminal: "mission-terminal" }), {
    source: "apps/usaf/f35a/mission-terminal", route: "usaf/f35a/mission-terminal",
  });
  assert.throws(() => systemPaths("usaf", { level: "L4" }));
  assert.throws(() => systemPaths("joint", { level: "L3" }));
  assert.throws(() => systemPaths("usmc", { level: "L1", equipment: "f35b" }));
});

test("目录与锁文件中的应用一一对应，入口和旧网址唯一", () => {
  const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
  const installed = Object.keys(lock.packages).filter(key => key.startsWith("apps/") && !key.includes("/node_modules/"));
  assert.deepEqual(applications.map(app => app.source).sort(), installed.sort());
  const paths = new Set();
  for (const app of applications) {
    assert.ok(existsSync(new URL("../" + app.source + "/index.html", import.meta.url)), app.source);
    for (const path of [app.route, app.legacy].filter(Boolean)) {
      assert.ok(!paths.has(path), path);
      paths.add(path);
    }
  }
  for (const [id, scope] of [["f117", "usaf"], ["f35a", "usaf"], ["f35b", "usmc"]]) {
    assert.equal(applications.find(app => app.legacy === id)?.route, scope + "/" + id);
  }
});

test("第二代发布三款机型，第一代入口与旧链接保持独立", () => {
  const second = applications.filter(app => app.generation === 2);
  assert.deepEqual(second.map(app => app.route).sort(), ["v2/usaf/f117", "v2/usaf/f35a", "v2/usmc/f35b"]);
  for (const app of second) {
    assert.equal(app.legacy, undefined);
    assert.equal(app.source, "apps/" + app.route.slice(3) + "/tactical-command-v2");
  }
});

test("第三代卫星图独立发布，沿用装备短名", () => {
  const third = applications.filter(app => app.generation === 3);
  assert.deepEqual(third.map(app => app.route).sort(), ["v3/usaf/f117", "v3/usaf/f35a", "v3/usmc/f35b"]);
  for (const app of third) {
    assert.equal(app.legacy, undefined);
    assert.equal(app.source, "apps/" + app.route.slice(3) + "/tactical-command-v3");
  }
});
