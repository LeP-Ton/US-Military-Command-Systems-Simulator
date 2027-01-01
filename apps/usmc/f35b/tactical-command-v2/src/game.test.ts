import { expect, it } from "vitest";
import { carrierAt, confirmRoutes, editRoute, freshCampaign, prepare, tick } from "@usaf/f35a-v2/game";
import { missionTerrain } from "@usaf/tactical-v2/terrain";
import { restoreCampaign } from "@usaf/f35a-v2/persistence";

it("二代滨海等高线使用真实海岸，返舰后下一关只补入一架", () => {
  let state = prepare(freshCampaign("CRETE", true), "survey");
  const start = state.operation!.origin;
  state = confirmRoutes(editRoute(state, "B-02", { type: "ADD_WAYPOINT", position: { x: start.x + 25, y: start.y } }));
  for (let i = 0; i < 400; i++) state = tick(state);
  state = restoreCampaign(JSON.parse(JSON.stringify(state)), true)!;
  const op = state.operation!;
  const terrain = missionTerrain(op.battlefield, "F-35B");
  expect(terrain.sampleStep).toBe(1);
  expect(terrain.coast!.distance(op.origin.x, op.origin.y)).toBeLessThan(-30);
  expect(op.origin).toEqual(carrierAt(op.battlefield).position);
  expect(op.frames[1].flight!.route.waypoints[0].position).toEqual(start);
  expect(op.frames[1].flight!.route.waypoints.at(-1)!.position).toEqual(op.origin);
  for (const frame of op.frames) if (!frame.flight) frame.phase = "lost";
  op.integrity = { S1: 0, S2: 0 };
  for (let i = 0; i < 1200 && state.operation; i++) state = tick(state);
  expect(state.result).toMatchObject({ success: true, recoveries: 1, losses: 3 });
  expect(prepare(state, "service").operation!.frames.map(f => f.id)).toEqual(["B-01", "B-02"]);
});
