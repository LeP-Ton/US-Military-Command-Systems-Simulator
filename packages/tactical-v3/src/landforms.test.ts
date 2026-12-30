import { describe, expect, it } from "vitest";
import { generateCampaign } from "../../tactical/src/procedural/campaignGenerator";
import { landscape, type Landscape } from "@usaf/tactical-v2/geography/landscape";
import { watershed } from "@usaf/tactical-v2/geography/hydrology";
import { regionalGrid } from "@usaf/tactical-v2/geography/landforms";
import { renderSatellite } from "./raster";
import { regionFor, regions } from "@usaf/tactical-v2/geography/region";

// 演示代码和地域是一组回归样本，避免调整地域清单时静默改变整个任务网络。
const examples = [
  ["ATLAS", "temperate"], ["PLAINS", "plains"], ["DUNE", "desert"], ["ARID", "arid"],
  ["CRETE", "mediterranean"], ["AMAZON", "rainforest"], ["STEPPE", "steppe"], ["AURORA", "tundra"],
] as const;

function averageRelief(grid: Float32Array) {
  let total = 0;
  for (let y = 0; y < 1000; y += 50) for (let x = 0; x < 1000; x += 50) {
    let min = Infinity, max = -Infinity;
    for (let j = y; j < y + 50; j++) for (let i = x; i < x + 50; i++) {
      const h = grid[j * 1001 + i];
      min = Math.min(h, min);
      max = Math.max(h, max);
    }
    total += max - min;
  }
  return total / 400;
}

function thumbnail(field: Landscape, seed: string) {
  const pixels = new Uint8ClampedArray(128 * 128 * 4);
  renderSatellite(field, seed, !!field.water, 128, pixels);
  return pixels;
}

describe("第三代地域地貌", () => {
  it("八个行动代码覆盖全部地域，所有节点和出动后的地域一致", () => {
    expect(new Set(examples.map(([code]) => regionFor(code)))).toEqual(new Set(regions));
    for (const [code, id] of examples) {
      for (const { missionSeed } of generateCampaign(code).nodes) {
        expect(regionFor(missionSeed).id).toBe(id);
        expect(regionFor(missionSeed + "-M01").id).toBe(id);
      }
    }
  });

  it.each(examples)("%s 的两个篇章均可生成完整地表、汇流和卫星图", (code, id) => {
    const seed = code + ":C0-0-M01";
    for (const model of ["F-117", "F-35A"] as const) {
      const field = landscape(seed, model);
      expect(field.region?.id).toBe(id);
      expect(field.regionName).toEqual(regionFor(code).name);
      expect(field.terrainVersion).toBe("km-2");
      expect(!!field.water).toBe(model === "F-35A");
      const water = watershed(field);
      expect(water.floor.every(Number.isFinite)).toBe(true);
      expect(water.courses.length).toBeGreaterThan(0);
      if (id === "tundra") expect(water.lakes.length).toBeGreaterThan(100);
      if (id === "arid" || id === "desert") {
        expect(water.salt).toBeDefined();
        expect(water.lakes.every(lake => lake.area < 72)).toBe(true);
      }
      if (field.water) {
        for (let y = 0; y <= 1000; y += 5) {
          const { x } = field.water.channel(y);
          expect(field.elevation(x, y)).toBeLessThan(Math.min(field.elevation(x - 4, y), field.elevation(x + 4, y)));
        }
      }
      const image = thumbnail(field, seed);
      expect(image.every((value, i) => i % 4 !== 3 || value === 255)).toBe(true);
      expect(image.some((value, i) => i % 4 === 1 && value > 50)).toBe(true);
    }
  });

  it("同一构造轴切换地域后，温带平原和中东沙漠比对应山地更开阔", () => {
    const sample = (code: string) => averageRelief(regionalGrid("RELIEF:C0-0-M01", regionFor(code), false).grid);
    expect(sample("DUNE")).toBeLessThan(sample("ARID") * .65);
    expect(sample("PLAINS")).toBeLessThan(sample("ATLAS") * .65);
  });

  it("旧版温带和荒漠仍按旧随机流恢复，新版跨缓存重建的影像一致", () => {
    const seed = "AMAZON:C0-0-M01";
    const first = landscape(seed, "F-35A");
    expect(landscape(seed, "F-35A", "km-1").region?.id).toBe("desert");
    expect(regionFor("ATLAS", "km-1").id).toBe("temperate");
    const pixels = thumbnail(first, seed);
    for (const code of ["DUNE", "ATLAS", "PLAINS"]) landscape(code);
    const second = landscape(seed, "F-35A");
    expect(second).not.toBe(first);
    const restored = thumbnail(second, seed);
    expect(restored.every((v, i) => v === pixels[i])).toBe(true);
  });
});
