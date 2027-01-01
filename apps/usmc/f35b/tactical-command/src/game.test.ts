import { expect, it } from "vitest";
import { coastMap } from "@usaf/sim-core";
import { carrierAt, confirmRoutes, editRoute, freshCampaign, networkFor, prepare, tick } from "@usaf/f35a/game";
import { restoreCampaign } from "@usaf/f35a/persistence";

it("一代保留岸上矩形遮蔽，舰载机使用独立机号、航程和存档", () => {
  const state = prepare(freshCampaign("CRETE", true), "survey");
  const field = state.operation!.battlefield;
  const coast = coastMap(field.seed, field.coastLayout!);
  expect(networkFor(state).nodes[0].code).toBe("B-01");
  expect(field.terrain.length).toBeGreaterThan(0);
  for (const zone of field.terrain) {
    for (let y = zone.y; y <= zone.y + zone.height; y += 8) {
      for (let x = zone.x; x <= zone.x + zone.width; x += 8) expect(coast.distance(x, y)).toBeGreaterThan(0);
    }
    expect(zone.x + zone.width).toBeLessThanOrEqual(1000);
  }
  expect(restoreCampaign(state, 3)).toBeUndefined();
  expect(restoreCampaign(freshCampaign(), 3, true)).toBeUndefined();
});

it("一代刷新后继续追舰，落舰再出动后过关，下一关恢复四机", () => {
  let state = prepare(freshCampaign("CRETE", true), "survey");
  const start = state.operation!.origin;
  const nav = { x: start.x + 27, y: start.y };
  state = confirmRoutes(editRoute(state, "B-01", { type: "ADD_WAYPOINT", position: nav }));
  expect(state.operation!.frames[0].flight!.aircraft).toMatchObject({
    position: start, fuelRemaining: 2000, payloadRemaining: 1, speed: 4.3,
  });
  for (let i = 0; i < 440; i++) state = tick(state);
  state = restoreCampaign(JSON.parse(JSON.stringify(state)), 3, true)!;
  const op = state.operation!;
  expect(op.origin).toEqual(carrierAt(op.battlefield).position);
  expect(op.origin).not.toEqual(start);
  expect(op.frames[0].flight!.route.waypoints.map(w => w.position)).toEqual([start, nav, op.origin]);
  expect(op.frames[1].plannedRoute!.waypoints.map(w => w.position)).toEqual([op.origin, op.origin]);
  for (let i = 0; i < 1200; i++) state = tick(state);
  expect(state.operation!.recoveries).toBe(1);
  const deck = state.operation!.origin;
  expect(state.operation!.frames[0].parked!.position).toEqual(deck);
  state = confirmRoutes(state);
  expect(state.operation!.frames[0].flight!.aircraft.position).toEqual(deck);
  state.operation!.integrity = { S1: 0, S2: 0 };
  for (const frame of state.operation!.frames.slice(1)) frame.phase = "lost";
  for (let i = 0; i < 1800 && !state.result; i++) state = tick(state);
  expect(state.result).toMatchObject({ success: true, recoveries: 2, losses: 3 });
  expect(prepare(state, "service").operation!.frames.map(f => f.id)).toEqual(["B-01", "B-02", "B-03", "B-04"]);
});
