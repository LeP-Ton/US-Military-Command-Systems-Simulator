import { describe, expect, it } from "vitest";
import { createFlightPlan } from "../domain/fleet";
import { traceRoute } from "./routePath";

function commands(waypoints: Parameters<typeof traceRoute>[1]) {
  const result: string[] = [];
  traceRoute({
    moveTo: (x, y) => result.push(`M ${x} ${y}`),
    lineTo: (x, y) => result.push(`L ${x} ${y}`),
  }, waypoints);
  return result;
}

describe("地图航线描边", () => {
  const home = { x: 100, y: 900 };
  const target = { x: 500, y: 400 };
  const other = { x: 100, y: 200 };

  it("同基地单航点往返只描一次，保留实际返航点", () => {
    const route = createFlightPlan(home, target, home);
    expect(commands(route.waypoints)).toEqual(["M 100 900", "L 500 400", "M 100 900"]);
    expect(route.waypoints.map((point) => point.kind)).toEqual(["INSERTION", "NAVIGATION", "RECOVERY"]);
  });

  it("不同回收点和三角航线均连续绘制", () => {
    const route = createFlightPlan(home, target, other);
    expect(commands(route.waypoints)).toEqual(["M 100 900", "L 500 400", "L 100 200"]);
    expect(commands([...route.waypoints, { position: home }])).toEqual(["M 100 900", "L 500 400", "L 100 200", "L 100 900"]);
  });

  it("跳过重叠航段后从正确位置继续绘制", () => {
    const points = [home, other, home, target].map((position) => ({ position }));
    expect(commands(points)).toEqual(["M 100 900", "L 100 200", "M 100 900", "L 500 400"]);
  });
});
