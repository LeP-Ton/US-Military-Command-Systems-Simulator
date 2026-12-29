import { describe, expect, it } from "vitest";
import { missionTerrain, markTerrain, terrainFor, terrainFactor } from "@usaf/tactical-v2/terrain";
import { landscape } from "./geography";
import { renderSatellite, resolution } from "./raster";

describe("第三代公里地表", () => {
  const seed = "ATLAS:C0-0-M01";
  it.each(["F-117", "F-35A"] as const)("%s 预览、在途恢复、历史任务和二代进度各用对应地表", model => {
    const classic = terrainFor(seed, model);
    const current = landscape(seed, model);
    const plan = { seed, elapsedMs: 0 };
    const active = { seed, elapsedMs: 12935 };
    expect(missionTerrain(plan, model)).toBe(classic);
    expect(missionTerrain(plan, model, landscape)).toBe(current);
    expect(missionTerrain(active, model, landscape)).toBe(classic);
    const saved = JSON.parse(JSON.stringify(markTerrain(active)));
    expect(saved.terrainVersion).toBe("km-2");
    expect(missionTerrain(saved, model, landscape)).toBe(current);
    expect(missionTerrain(saved, model)).toBe(classic);
    const old = missionTerrain({ ...saved, terrainVersion: "km-1" }, model, landscape);
    expect(old).toBe(landscape(seed, model, "km-1"));
    expect(old).not.toBe(current);
    expect(old.elevation(123, 456)).toBe(model === "F-117" ? 19.685665130615234 : 17.777935028076172);
    for (const x of [0, 227.25, 915.875, 1000]) {
      expect(Number.isFinite(current.elevation(x, 1000 - x))).toBe(true);
      expect(current.elevation(x, 1000 - x)).not.toBe(classic.elevation(x, 1000 - x));
    }
    expect(terrainFor(seed, model)).toBe(classic);
  });

  it("一公里间隔可采到四公里网格之间的小山脊，旧地表仍使用原有间隔", () => {
    const site = { x: 0, y: 0 }, plane = { x: 8, y: 0 };
    const elevation = (x: number) => x === 2 ? 22 : 0;
    expect(terrainFactor({ elevation }, site, plane)).toBe(1);
    expect(terrainFactor({ elevation, sampleStep: 1 }, site, plane)).toBe(.3);
  });

  it("主河道按法向控制宽度，逐行连续且位于谷底", () => {
    expect(resolution).toBe(1280 * 3);
    const field = landscape(seed, "F-35A"), water = field.water!;
    const size = 1000;
    const data = new Uint8ClampedArray(size * size * 4);
    renderSatellite(field, seed, true, size, data);
    for (let y = 0; y < size; y++) {
      const { x, normal, width } = water.channel(y);
      expect(width).toBeGreaterThanOrEqual(.3);
      expect(width).toBeLessThanOrEqual(1.5);
      expect(normal).toBeGreaterThan(0);
      expect(field.elevation(x, y)).toBeLessThan(field.elevation(x - 4, y));
      expect(field.elevation(x, y)).toBeLessThan(field.elevation(x + 4, y));
      const i = 4 * (size * y + Math.round(x));
      expect(data[i + 2]).toBeGreaterThan(data[i] + 25);
    }
  });
});
