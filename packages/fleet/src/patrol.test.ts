import { expect, it } from "vitest";
import { coastMap, layoutFor } from "@usaf/sim-core";
import { patrolFor, patrolPeriod } from "./patrol";

const examples = [
  ["DUNE", "islands"], ["ISLAND", "peninsula"], ["CRETE", "gulf"],
  ["FJORD", "strait"], ["AMAZON", "transverse"], ["AURORA", "transverse"],
  ["HARBOR", "twoSided"], ["ATLAS", "west"],
] as const;

it("首关示例与文档对应，巡航速度连续且舰艏对准航向", () => {
  for (const [code, layout] of examples) {
    const node = code + ":C0-0";
    expect(layoutFor(node)).toBe(layout);
    const seed = node + "-M01";
    const { locate } = patrolFor(seed, layout);
    let slow = Infinity, fast = 0, alignment = 1;
    for (let t = 0; t < patrolPeriod; t += 1000) {
      const { position, heading } = locate(t);
      const next = locate(t + 1000).position;
      const dx = next.x - position.x, dy = next.y - position.y;
      const speed = Math.hypot(dx, dy);
      slow = Math.min(slow, speed);
      fast = Math.max(fast, speed);
      alignment = Math.min(alignment, (dx * Math.sin(heading) - dy * Math.cos(heading)) / speed);
    }
    expect(slow).toBeGreaterThan(0);
    expect(fast / slow).toBeLessThan(1.03);
    expect(alignment).toBeGreaterThan(.97);
  }
});

it("海峡、双侧沿海与南北海岸的海陆分布相反，海湾有开口及两岸", () => {
  const water = (name: string) => {
    const seed = name + ":C0-0";
    const map = coastMap(seed + "-M01", layoutFor(seed));
    return (x: number, y: number) => map.distance(x, y) < 0;
  };
  const cross = (code: string) => [40, 500, 960].map(x => water(code)(x, 500));
  expect(cross("FJORD")).toEqual([false, true, false]);
  expect(cross("HARBOR")).toEqual([true, false, true]);
  expect(cross("CRETE")).toEqual([true, true, false]);
  expect([80, 920].map(y => water("CRETE")(450, y))).toEqual([false, false]);
  expect([80, 920].map(y => water("AMAZON")(500, y))).toEqual([true, false]);
  expect([80, 920].map(y => water("AURORA")(500, y))).toEqual([false, true]);
});

// 以 5 公里间隔做连通域检查。过滤只有几个像素的礁石，避免把礁点当成独立岛屿。
it("七类海岸保留连续大陆，群岛与其他大陆近岸均有被水面隔开的岛屿", () => {
  for (const [code, layout] of examples) {
    const map = coastMap(code + ":C0-0-M01", layout);
    const n = 201;
    const land = Uint8Array.from({ length: n * n }, (_, i) =>
      Number(map.distance((i % n) * 5, Math.floor(i / n) * 5) > 0));
    let islands = 0, mainland = 0;
    for (let i = 0; i < land.length; i++) {
      if (!land[i]) continue;
      const queue = [i];
      land[i] = 0;
      let touchesEdge = false;
      for (const j of queue) {
        const x = j % n;
        if (!x || x === n - 1 || j < n || j >= n * (n - 1)) touchesEdge = true;
        for (const k of [j + 1, j - 1, j + n, j - n]) {
          if (!land[k] || Math.abs(k % n - x) > 1) continue;
          land[k] = 0;
          queue.push(k);
        }
      }
      if (touchesEdge) mainland = Math.max(mainland, queue.length);
      else if (queue.length >= 16) islands++;
    }
    expect(mainland, code).toBeGreaterThan(5000);
    expect(islands, code).toBeGreaterThanOrEqual(layout === "islands" ? 5 : 2);
  }
});
