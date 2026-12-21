import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { applications } from "../apps/catalog.js";

const root = new URL("../", import.meta.url);
const dist = new URL("dist/", root);

for (const { source, route, legacy } of applications) {
  cpSync(new URL(source + "/dist", root), new URL(route, dist), { recursive: true });
  if (!legacy) continue;

  // 兼容旧书签、查询参数和仓库子路径，沿用同源浏览器存档。
  const alias = new URL(legacy + "/", dist);
  mkdirSync(alias, { recursive: true });
  writeFileSync(new URL("index.html", alias), `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>美国军事指挥系统模拟器</title>
<script>location.replace("../${route}/" + location.search + location.hash)</script>
<a href="../${route}/">进入篇章 / Enter campaign</a></html>\n`);
}
