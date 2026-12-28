import { describe, expect, it } from "vitest";
import type { RouteSegment } from "@usaf/tactical-v2/edition";
import { chevrons } from "./route";

const leg: RouteSegment["primary"] = {
  from: { x: 0, y: 80 }, to: { x: 640, y: 80 }, state: "planned", recovery: false,
};

describe("三代航线方向标记", () => {
  it("按屏幕距离控制密度，为符号和标签让位", () => {
    const blocked = { x: 70, y: 30, width: 20, height: 20 };
    expect(chevrons(leg, 1, 0, 0, [])).toHaveLength(4);
    const arrows = chevrons(leg, .5, 0, 0, [blocked]);
    expect(arrows).toHaveLength(2);
    expect(arrows.every(a => a.x < 64 || a.x > 96)).toBe(true);
    expect(chevrons(leg, .5, 0, 0, [{ x: 0, y: 0, width: 320, height: 80 }])).toEqual([]);
  });

  it("共线的去程和返航方向相反，分居航线两侧", () => {
    const back = { ...leg, from: leg.to, to: leg.from, recovery: true };
    const [a] = chevrons(leg, 1, 0, 6, []);
    const [b] = chevrons(back, 1, 0, 6, []);
    expect(a.y).toBeLessThan(80);
    expect(b.y).toBeGreaterThan(80);
    expect(b.angle - a.angle).toBeCloseTo(Math.PI);
  });

  it("只在执行中的剩余航段移动，已完成和过短航段留空", () => {
    const active = { ...leg, state: "active" as const };
    const start = chevrons(active, 1, 200, 0, [], 0);
    expect(start.every(a => a.x > 200)).toBe(true);
    expect(chevrons(active, 1, 200, 0, [], 500)[0].x).toBeGreaterThan(start[0].x);
    expect(chevrons(active, 1, 630, 0, [])).toEqual([]);
    expect(chevrons({ ...leg, state: "completed" }, 1, 0, 0, [])).toEqual([]);
  });
});
