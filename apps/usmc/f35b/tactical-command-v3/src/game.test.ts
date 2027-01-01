import { describe, expect, it } from "vitest";
import {
  carrierAt, confirmRoutes, editRoute, freshCampaign, missions, networkFor, prepare, previewOperation, tick,
} from "@usaf/f35a-v2/game";
import { restoreCampaign } from "@usaf/f35a-v2/persistence";
import { coastMap, coastNames } from "@usaf/sim-core";
import { missionTerrain } from "@usaf/tactical-v2/terrain";

describe("滨海舰载机群", () => {
  it("舰艇全程在海上，各层目标和真实雷达部署在岸上", () => {
    const state = freshCampaign("CRETE", true);
    expect(networkFor(state).nodes[0].code).toBe("B-01");
    const initial = previewOperation(state, "survey").battlefield;
    const field = missionTerrain(initial, "F-35B");
    for (let t = 0; t <= 1200000; t += 5000) {
      const { x, y } = carrierAt(initial, t).position;
      expect(field.coast!.distance(x, y)).toBeLessThan(-30);
      expect(field.elevation(x, y)).toBe(0);
    }
    for (const seed of ["CRETE", "LIGHTNING", "ATLAS", "AMAZON", "DUNE", "ARID", "STEPPE", "AURORA"]) {
      const layouts = new Set();
      for (const { id } of missions) {
        const op = previewOperation(freshCampaign(seed, true), id);
        const { battlefield } = op;
        layouts.add(battlefield.coastLayout);
        const map = coastMap(battlefield.seed, battlefield.coastLayout!);
        for (const p of op.positions) expect(map.distance(p.x, p.y)).toBeGreaterThan(50);
        for (const { position } of battlefield.radars) expect(map.distance(position.x, position.y)).toBeGreaterThan(0);
        expect(carrierAt(battlefield, 1_200_000).position).toEqual(op.origin);
        let closest = Infinity, farthest = 0;
        for (let t = 0; t < 1_200_000; t += 2500) {
          const { x, y } = carrierAt(battlefield, t).position;
          closest = Math.min(closest, -map.distance(x, y), x, y, 1000 - x, 1000 - y);
          for (const p of op.positions) farthest = Math.max(farthest, Math.hypot(p.x - x, p.y - y));
        }
        expect(closest).toBeGreaterThan(30);
        expect(farthest).toBeLessThan(940);
      }
      expect(layouts).toEqual(new Set(Object.keys(coastNames)));
    }
  }, 20000);

  it("无布局标记的旧存档仍在原西岸和椭圆上，任务计时跨圈连续", () => {
    const field = { seed: "CRETE:C0-0-M01", elapsedMs: 0 };
    expect(carrierAt(field).position).toEqual({ x: 153, y: 500 });
    expect(carrierAt(field, 300_000).position).toEqual({ x: 115, y: 315 });
    expect(missionTerrain(field, "F-35B").shore).toBeDefined();
    const op = previewOperation(freshCampaign("CRETE", true), "survey");
    expect(missionTerrain(op.battlefield, "F-35B").coast!.layout).toBe("gulf");
    expect(carrierAt(op.battlefield, 152_500)).toEqual(carrierAt(op.battlefield, 1_352_500));
  });

  it("旧七布局快照与新版同种子并存时，地表和舰位各自按版本复现", () => {
    const field = previewOperation(freshCampaign("CRETE", true), "survey").battlefield;
    const previous = { seed: field.seed, coastLayout: field.coastLayout, elapsedMs: 0 };
    expect(field.coastVersion).toBe(2);
    const old = missionTerrain(previous, "F-35B");
    expect(old.coast?.version).toBe(1);
    expect(Math.round(carrierAt(previous).position.x)).toBe(140);
    const current = missionTerrain(field, "F-35B");
    expect(current.coast?.version).toBe(2);
    expect(carrierAt(field).position).not.toEqual(carrierAt(previous).position);
    expect(missionTerrain(previous, "F-35B")).toBe(old);
    expect(carrierAt(JSON.parse(JSON.stringify(field)), 700_000)).toEqual(carrierAt(field, 700_000));
  });

  it("相同布局会按不同海岸选取不同舰位，换任务后可复现原航道", () => {
    const op = previewOperation(freshCampaign("CRETE", true), "survey");
    const other = previewOperation(freshCampaign("LIGHTNING", true), "survey");
    expect(other.battlefield.coastLayout).toBe(op.battlefield.coastLayout);
    const p = carrierAt(op.battlefield, 400_000);
    expect(p).not.toEqual(carrierAt(other.battlefield, 400_000));
    for (const seed of ["ATLAS", "DUNE"]) {
      for (const { id } of missions) previewOperation(freshCampaign(seed, true), id);
    }
    expect(carrierAt(op.battlefield, 400_000)).toEqual(p);
  });

  it("在空起点不漂移，返舰点、待命机与后续起飞随舰移动，读档后继续追舰", () => {
    let state = prepare(freshCampaign("CRETE", true), "survey");
    const start = state.operation!.origin;
    const waypoint = { x: start.x + 32, y: start.y };
    state = confirmRoutes(editRoute(state, "B-01", { type: "ADD_WAYPOINT", position: waypoint }));
    expect(state.operation!.frames[0].flight!.aircraft).toMatchObject({
      position: start, fuelRemaining: 2000, payloadRemaining: 1, speed: 4.3,
    });
    for (let i = 0; i < 240; i++) state = tick(state);
    const { frames, origin } = state.operation!;
    expect(origin).not.toEqual(start);
    expect(frames[0].flight!.route.waypoints.map(p => p.position)).toEqual([start, waypoint, origin]);
    expect(frames[1].plannedRoute!.waypoints.map(p => p.position)).toEqual([origin, origin]);
    expect(restoreCampaign(state)).toBeUndefined();
    expect(restoreCampaign(freshCampaign(), true)).toBeUndefined();
    state = restoreCampaign(JSON.parse(JSON.stringify(state)), true)!;
    state = confirmRoutes(editRoute(state, "B-02", { type: "ADD_WAYPOINT", position: waypoint }));
    expect(state.operation!.frames[1].flight!.aircraft.position).toEqual(origin);
    for (let i = 0; i < 1800 && state.operation!.recoveries < 2; i++) state = tick(state);
    const op = state.operation!;
    expect(op.recoveries).toBe(2);
    expect(op.frames[1].lastRoute!.waypoints.at(-1)!.position).toEqual(op.origin);
    expect(op.frames[0].parked!.position).toEqual(op.origin);
    expect(op.frames[0].plannedRoute!.waypoints.map(p => p.position)).toEqual([op.origin, waypoint, op.origin]);
    const next = confirmRoutes(state).operation!.frames[0];
    expect(next.sorties).toBe(2);
    expect(next.flight!.aircraft.position).toEqual(op.origin);
  });

  it("清空目标后等最后一架返舰再结算，复盘保留落舰位置", () => {
    let state = prepare(freshCampaign("CRETE", true), "survey");
    const op = state.operation!;
    state = confirmRoutes(editRoute(state, "B-01", {
      type: "ADD_WAYPOINT", position: { x: op.origin.x + 10, y: op.origin.y },
    }));
    state.operation!.integrity = { S1: 0, S2: 0 };
    state = tick(state);
    expect(state.result).toBeNull();
    for (let i = 0; i < 600 && !state.result; i++) state = tick(state);
    expect(state.result).toMatchObject({ success: true, recoveries: 1 });
    const snapshot = state.debriefs.survey!;
    expect(snapshot.frames[0].parked!.position).toEqual(carrierAt(snapshot.battlefield).position);
    const next = prepare(state, "service").operation!;
    expect(next.origin).toEqual(carrierAt(next.battlefield).position);
    expect(next.battlefield.coastLayout).not.toBe(op.battlefield.coastLayout);
  });
});
