import { describe, expect, it } from "vitest";
import { createFlightPlan } from "../domain/fleet";
import type { MissionStatus, RouteState, Vector2 } from "../domain/types";
import { routeArrows, routeSegments } from "./routePath";

const home = { x: 100, y: 900 };
const target = { x: 500, y: 400 };
const other = { x: 100, y: 200 };
const extractionArea = { x: 50, y: 150, width: 100, height: 100 };

function segments(route: RouteState, status: MissionStatus = "PLANNING") {
  return routeSegments({ route, status, extractionArea });
}

function navigation(points: Vector2[], activeWaypointIndex = 1): RouteState {
  return {
    activeWaypointIndex,
    waypoints: points.map((position, i) => ({
      id: String(i), position, kind: i ? "NAVIGATION" : "INSERTION", status: i ? "PENDING" : "LOCKED",
    })),
  };
}

describe("地图航段与方向", () => {
  it("追舰航段从飞机当前位置连向甲板，保留已飞过的航点", () => {
    const route = createFlightPlan(home, target, other);
    route.activeWaypointIndex = 2;
    const current = { x: 245, y: 320 };
    const legs = routeSegments({ route, status: "RUNNING", extractionArea }, current);
    expect(legs.map(item => item.primary)).toEqual([
      { from: home, to: target, recovery: false, state: "completed" },
      { from: current, to: other, recovery: true, state: "active" },
    ]);
    expect(route.waypoints.map(w => w.position)).toEqual([home, target, other]);
  });

  it("同基地往返共用描边，去程和返航箭头分列两侧", () => {
    const route = createFlightPlan(home, { x: 340, y: 900 }, home);
    const legs = segments(route);
    expect(legs).toHaveLength(1);
    const { primary, opposite } = legs[0];
    expect(primary.recovery).toBe(false);
    expect(opposite?.recovery).toBe(true);
    const out = routeArrows(primary, 1, 8, [], 0);
    const back = routeArrows(opposite!, 1, 8, [], 0);
    expect(out.map((arrow) => arrow.x)).toEqual([140, 220, 300]);
    expect(back.map((arrow) => arrow.x)).toEqual([300, 220, 140]);
    expect(out[0]).toMatchObject({ y: 892, angle: 0 });
    expect(back[0]).toMatchObject({ y: 908, angle: Math.PI });
    expect(route.waypoints.map((point) => point.kind)).toEqual(["INSERTION", "NAVIGATION", "RECOVERY"]);
  });

  it("进入返航时以回程为当前方向，落地后两段均已完成", () => {
    const route = createFlightPlan(home, target, home);
    route.activeWaypointIndex = 2;
    const [leg] = segments(route, "RUNNING");
    expect(leg.primary).toMatchObject({ from: target, to: home, recovery: true, state: "active" });
    expect(leg.opposite?.state).toBe("completed");
    route.activeWaypointIndex = 3;
    expect(segments(route, "SUCCESS")[0].primary.state).toBe("completed");
  });

  it("异地回收和三角航线保留各段，导航航点不误判为回收", () => {
    const route = createFlightPlan(home, target, other);
    expect(segments(route).map(({ primary }) => primary.recovery)).toEqual([false, true]);
    expect(segments(navigation([home, target, other, home]))).toHaveLength(3);
  });

  it("去程经由中间航点，回程直飞，重叠段仍只描一次", () => {
    const route = createFlightPlan(home, other, home);
    route.waypoints.splice(1, 0, { ...route.waypoints[1], id: "mid", position: { x: 100, y: 600 } });
    const legs = segments(route);
    expect(legs).toHaveLength(2);
    expect(legs.every((leg) => leg.opposite?.recovery)).toBe(true);
  });

  it("重合航段后从正确位置继续，忽略零长度与重复方向", () => {
    const route = navigation([home, home, other, home, other, home, target], 4);
    const legs = segments(route, "RUNNING");
    expect(legs).toHaveLength(2);
    expect(legs[0].primary.state).toBe("active");
    expect(legs[1].primary).toMatchObject({ from: home, to: target, state: "planned" });
    expect(segments(createFlightPlan(home, undefined, home))).toEqual([]);
  });

  it("F-117 以撤离区内的末点识别撤离段，仅正在执行的航段高亮", () => {
    const route = navigation([home, target, { x: 420, y: 350 }, other], 2);
    const legs = segments(route, "RUNNING");
    expect(legs.map((item) => item.primary.state)).toEqual(["completed", "active", "planned"]);
    expect(legs.map((item) => item.primary.recovery)).toEqual([false, false, true]);
    expect(segments(route, "FAILED").some((item) => item.primary.state === "active")).toBe(false);
    expect(segments(route, "SUCCESS").some((item) => item.primary.state === "active")).toBe(false);
  });
});

describe("航向箭头布局", () => {
  const leg = { from: { x: 0, y: 0 }, to: { x: 320, y: 0 }, state: "active", recovery: false } as const;

  it("依据浏览器时间沿航向匀速移动，缩放后间距保持约 80 像素", () => {
    for (const scale of [0.5, 1, 2]) {
      const first = routeArrows(leg, scale, 0, [], 0, 0);
      const next = routeArrows(leg, scale, 0, [], 0, 1000);
      expect(first[1].x - first[0].x).toBe(80);
      expect(next[0].x - first[0].x).toBeCloseTo(18);
    }
  });

  it("规划、已完成和减少动态效果时使用静态箭头", () => {
    for (const state of ["planned", "completed"] as const) {
      expect(routeArrows({ ...leg, state }, 1, 0, [], 0, 1300)).toEqual(routeArrows(leg, 1, 0, [], 0));
    }
  });

  it("短段只保留一个箭头，空间不足时避开标记", () => {
    const short = { ...leg, to: { x: 0, y: 70 } };
    const arrows = routeArrows(short, 1, 0, [], 0);
    expect(arrows).toHaveLength(1);
    expect(arrows[0].angle).toBe(Math.PI / 2);
    for (const time of [0, 400, 900, 1300, 1900]) {
      const moving = routeArrows(short, 1, 0, [], 0, time);
      expect(moving).toHaveLength(1);
      expect(moving[0].y).toBeGreaterThanOrEqual(24);
      expect(moving[0].y).toBeLessThanOrEqual(46);
    }
    expect(routeArrows(short, 1, 0, [{ x: -10, y: 5, width: 20, height: 60 }], 0)).toEqual([]);
    expect(routeArrows(short, 1, 0, [], 65)).toEqual([]);
  });

  it("箭头避开飞机、航点和编号，流动箭头不会出现在飞机后方", () => {
    const boxes = [{ x: 102, y: -8, width: 40, height: 16 }];
    const arrows = routeArrows(leg, 1, 0, boxes, 85, 0);
    expect(arrows.map((arrow) => arrow.x)).toEqual([200, 280]);
    expect(routeArrows(leg, 1, 0, boxes, 0).every(({ x }) => x < 96 || x > 148)).toBe(true);
  });
});
