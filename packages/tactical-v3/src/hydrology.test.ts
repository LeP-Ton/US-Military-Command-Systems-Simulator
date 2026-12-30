import { describe, expect, it } from "vitest";
import { coverAt } from "./ecology";
import { extentKm, landscape } from "@usaf/tactical-v2/geography/landscape";
import { bendAt, drainage, lakeDepth, mainBed, sampleWater, side, spacing, watershed } from "@usaf/tactical-v2/geography/hydrology";

const seed = "ATLAS:C0-0-M01";
const index = (x: number, y: number) => (y * side + x) / spacing;

describe("第三代卫星水系", () => {
  it.each(["F-117", "F-35A"] as const)("%s 汇流方向、湖面、出水口和全图集水面积一致", model => {
    const field = landscape(seed, model);
    const { bed, level, depth, next, area, floor, lakes } = drainage(field);
    let drained = 0, uphill = 0, maxCut = 0, uneven = 0, invalidFlow = 0;
    for (let i = 0; i < next.length; i++) {
      const j = next[i];
      if (depth[i] > 0 && (level[i] !== bed[i] || bed[i] <= floor[i])) uneven++;
      if (j < 0) {
        drained += area[i];
        continue;
      }
      if (area[i] >= area[j] || Math.abs(i % side - j % side) > 1 || Math.abs(j - i) > side + 1) invalidFlow++;
      if (bed[j] > bed[i]) uphill++;
      maxCut = Math.max(maxCut, floor[i] - bed[i]);
    }
    expect({ drained, uphill, uneven, invalidFlow }).toEqual({
      drained: extentKm ** 2, uphill: 0, uneven: 0, invalidFlow: 0,
    });
    expect(maxCut).toBeLessThanOrEqual((field.water ? 1.85 : 2.25) + 1e-5);
    expect(lakes.filter(lake => lake.area >= 580).length).toBeGreaterThanOrEqual(field.water ? 2 : 1);
    for (const lake of lakes) {
      const bottom = index(lake.x, lake.y);
      const out = next[lake.outlet];
      expect(bed[bottom]).toBe(lake.elevation);
      expect(bed[lake.outlet]).toBe(lake.elevation);
      expect(out).toBeGreaterThanOrEqual(0);
      expect(depth[out]).toBeLessThanOrEqual(0);
      expect(bed[out]).toBeLessThanOrEqual(lake.elevation);
      expect(field.elevation(lake.x, lake.y)).toBe(floor[bottom]);
    }
  });

  it("同一位置只有地面低于溢流口才蓄水，中央高地保留为岛", () => {
    // 平地上挖一圈盆地，东岸只有一个低口，随后把该低口降低到盆底。
    const basin = (spill: number) => ({
      elevation(x: number, y: number) {
        const radius = Math.max(Math.abs(x - 500), Math.abs(y - 500));
        if (y === 500 && x > 512) return spill;
        return radius > 2 && radius <= 12 ? 10 : 18;
      },
    });
    const wet = drainage(basin(12));
    expect(wet.lakes).toHaveLength(1);
    expect(wet.lakes[0].elevation).toBe(12);
    expect(wet.depth[index(508, 500)]).toBe(2);
    expect(wet.depth[index(500, 500)]).toBeLessThanOrEqual(0);
    // 即使两个采样点都在水下，中间一公里处高于水面的岩脊也不能被淹。
    expect(lakeDepth(wet, 507, 500, 13)).toBeLessThan(0);
    expect(lakeDepth(wet, 507, 500, 11)).toBeGreaterThan(0);
    expect(drainage(basin(10)).lakes).toHaveLength(0);
  });

  it("两个水文网格点之间的窄山脊阻断水流，不越过山脊向低地排水", () => {
    const plain = (x: number) => 30 - x * .02;
    const ridge = (x: number) => plain(x) + (x === 501 ? 5 : 0);
    const source = index(500, 500);
    expect(drainage({ elevation: plain }).next[source]).toBe(index(502, 500));
    expect(drainage({ elevation: ridge }).next[source]).toBeLessThan(0);
  });

  it("河谷支流接入主河道，旧河湾沿线及岸边限于低地，生成结果可复现", () => {
    const field = landscape(seed, "F-35A");
    const { channel } = field.water!;
    const map = watershed(field);
    expect(watershed(field)).toBe(map);
    const restored = watershed({ ...field });
    expect(restored.lakes).toEqual(map.lakes);
    expect(restored.courses).toEqual(map.courses);
    expect(new Set(map.courses.map(c => c.tier))).toEqual(new Set([0, 1, 2, 3]));
    const mouths = map.courses.filter(({ points }) => points.at(-2) === channel(points.at(-1)!).x);
    expect(mouths.length).toBeGreaterThan(10);
    expect(mainBed(extentKm)).toBeLessThan(mainBed(0));
    expect(map.bends.length).toBeGreaterThan(0);
    for (const bend of map.bends) {
      for (let step = -20; step <= 20; step++) {
        const y = bend.y + step * bend.length / 21;
        const river = channel(y);
        const { x, radius } = bendAt(bend, y, river.x)!;
        expect((Math.abs(x - river.x) - radius) * river.normal).toBeGreaterThan(river.width / 2);
        for (const dx of [-radius, 0, radius]) expect(field.elevation(x + dx, y)).toBeLessThan(9.5);
      }
    }
    for (const lake of map.lakes) expect(sampleWater(map.distance, lake.x, lake.y)).toBe(0);
  });

  it("近水低地形成湿地，平缓河岸可耕，陡坡和高山不铺农田", () => {
    expect(coverAt(12, .06, 0, .25, true).marsh).toBeGreaterThan(.7);
    expect(coverAt(12, .06, 9, .25, true).crop).toBeGreaterThan(.7);
    expect(coverAt(12, .6, 9, .25, true).crop).toBe(0);
    expect(coverAt(34, .06, 9, .25, false).crop).toBe(0);
    expect(coverAt(12, .06, 30, .25, true).marsh).toBe(0);
  });
});
