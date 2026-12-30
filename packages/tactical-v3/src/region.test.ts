import { describe, expect, it } from "vitest";
import { generateCampaign } from "../../tactical/src/procedural/campaignGenerator";
import { desertCoverAt } from "./ecology";
import { landscape } from "@usaf/tactical-v2/geography/landscape";
import { sampleWater, watershed } from "@usaf/tactical-v2/geography/hydrology";
import { renderSatellite } from "./raster";
import { desert, regionFor, temperate } from "@usaf/tactical-v2/geography/region";

describe("第三代地域风格", () => {
  it("同一行动代码跨篇章和节点保持地域，节点仍生成各自的地形", () => {
    expect(regionFor("ATLAS")).toBe(temperate);
    expect(regionFor("DUNE")).toBe(desert);
    for (const code of ["ATLAS", "DUNE", "NORTH:WEST", "A-M01"]) {
      const { nodes } = generateCampaign(code);
      for (const { missionSeed } of nodes) {
        expect(regionFor(missionSeed)).toBe(regionFor(code));
        expect(regionFor(missionSeed + "-M01")).toBe(regionFor(code));
      }
    }
    const first = landscape("DUNE:C0-0-M01", "F-117");
    const second = landscape("DUNE:C1-1-M01", "F-35A");
    expect(first.region).toBe(desert);
    expect(second.region).toBe(first.region);
    expect(landscape("DUNE:C1-1-M01", "F-117").elevation(400, 300)).not.toBe(first.elevation(400, 300));
  });

  it.each(["F-117", "F-35A"] as const)("%s 荒漠只让常年水体供水，干谷不产生灌溉带", model => {
    const field = landscape("DUNE:C0-0-M01", model);
    const map = watershed(field);
    const wet = watershed({ ...field, region: temperate });
    expect(map.lakes.length).toBeGreaterThan(0);
    expect(map.lakes.length).toBeLessThan(wet.lakes.length);
    expect(map.bends).toHaveLength(0);
    expect(map.salt?.some(v => v > 0)).toBe(true);
    expect(map.salt?.every((v, i) => v === 0 || map.depth[i] <= 0)).toBe(true);
    expect(map.distance.filter(v => v === 0).length).toBeLessThan(wet.distance.filter(v => v === 0).length / 4);
    for (const lake of map.lakes) {
      expect(sampleWater(map.distance, lake.x, lake.y)).toBe(0);
      expect(field.elevation(lake.x, lake.y)).toBeLessThan(lake.elevation);
    }
    const dry = map.courses.filter(({ points }) => sampleWater(map.distance, points[0], points[1]) > 25);
    expect(dry.length).toBeGreaterThan(map.courses.length / 2);
    if (field.water) {
      for (let y = 0; y <= 1000; y += 10) {
        expect(sampleWater(map.distance, field.water.channel(y).x, y)).toBeLessThan(2);
      }
    }
  });

  it("低缓干地形成沙地，河岸适合灌溉，绿洲局限在近水范围", () => {
    expect(desertCoverAt(12, .04, 60, .5, false)).toMatchObject({ crop: 0, green: 0, sand: 1 });
    expect(desertCoverAt(12, .04, 8, .5, true).crop).toBeGreaterThan(.7);
    expect(desertCoverAt(12, .04, 8, .5, false).crop).toBe(0);
    expect(desertCoverAt(19, .04, 2, .5, false).green).toBeGreaterThan(.8);
    expect(desertCoverAt(12, .6, 6, .5, true).crop).toBe(0);
    expect(desertCoverAt(31, .6, 50, 0, false)).toMatchObject({ rock: 1, sand: 0, green: 0 });
  });

  it("相同高程切换地域会改变卫星材质，重建荒漠仍逐像素一致", () => {
    const seed = "DUNE:C0-0-M01";
    const field = landscape(seed, "F-35A");
    const render = (region: typeof field.region) => {
      const pixels = new Uint8ClampedArray(256 * 256 * 4);
      renderSatellite({ ...field, region }, seed, true, 256, pixels);
      return pixels;
    };
    const original = render(desert);
    const repeated = render(desert);
    const other = render(temperate);
    let warm = 0, cool = 0;
    for (let i = 0; i < original.length; i += 4) {
      if (original[i] > original[i + 2] + 15) warm++;
      if (other[i] > other[i + 2] + 15) cool++;
    }
    expect(original.every((v, i) => v === repeated[i])).toBe(true);
    expect(warm).toBeGreaterThan(cool * 2);
  });
});
