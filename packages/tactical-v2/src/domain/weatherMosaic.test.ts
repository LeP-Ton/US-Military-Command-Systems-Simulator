import { describe, expect, it } from "vitest";
import { createRun } from "../game/gameReducer";
import { advanceWeather } from "../../../tactical/src/domain/weatherSystem";
import { missionTerrain, terrainFor } from "./terrain";
import { weatherPhase } from "./weatherPhase";
import { weatherDensity } from "./weatherDensity";
import { advanceFlight } from "./battlefield";
import { calculateDetectionFactors } from "./detectionModel";
import { inWeather, mosaicSpeedFactor, weatherMosaic, weatherLevels } from "./weatherMosaic";

const mission = createRun("WEATHER").currentMission!;
const flat = { elevation: () => 0 };
const storm = { ...mission.weather[0], x: 100, y: 200, width: 200, height: 160, kind: "STORM" as const, detectionFactor: .6 };

describe("二代天气格", () => {
  it.each(["CLOUD", "FOG", "RAIN", "STORM"] as const)("%s 有空白和多档色阶，恢复后保持相同轮廓", kind => {
    const cell = { ...storm, kind };
    const grid = weatherMosaic(cell, flat, 0);
    expect(new Set(grid.levels).size).toBeGreaterThan(6);
    expect(grid.levels).toContain(0);
    expect(weatherMosaic(JSON.parse(JSON.stringify(cell)), flat, 0)).toEqual(grid);
    grid.levels.forEach((level, i) => {
      const x = cell.x + (i % grid.columns + .5) * cell.width / grid.columns;
      const y = cell.y + (Math.floor(i / grid.columns) + .5) * cell.height / grid.rows;
      expect(inWeather({ x, y }, cell, flat, 0)).toBe(level > 0);
    });
  });

  it("云团局部连续，采样次序不会改变密度", () => {
    const sample = weatherDensity({ ...storm, kind: "CLOUD" });
    const points = [-.65, -.32, .04, .37, .62];
    const values = points.map(x => sample(x, .15, 5));
    points.forEach((x, i) => {
      expect(sample(x, .15, 5)).toBe(values[i]);
      expect(Math.abs(sample(x + .0001, .15, 5) - values[i])).toBeLessThan(.01);
    });
  });

  it("低地雾更浓，雾区随地形变化，刷新后同位置仍得到同一结果", () => {
    const fog = { ...storm, kind: "FOG" as const };
    const slope = { elevation: (x: number) => x < 200 ? 0 : 30 };
    const plain = weatherMosaic(fog, flat, 0);
    const grid = weatherMosaic(fog, slope, 0);
    expect(grid).not.toEqual(plain);
    expect(weatherMosaic(JSON.parse(JSON.stringify(fog)), slope, 0)).toEqual(grid);
    expect(weatherMosaic(fog, flat, 0)).toEqual(plain);
    const x = Math.floor(grid.columns / 4), y = Math.floor(grid.rows / 2);
    const low = y * grid.columns + x, high = y * grid.columns + grid.columns - x - 1;
    expect(grid.levels[low]).toBeGreaterThan(plain.levels[low]);
    expect(grid.levels[high]).toBeLessThan(plain.levels[high]);
    expect(Math.max(...grid.levels)).toBeLessThanOrEqual(weatherLevels);
  });

  it.each(["F-117", "F-35A"] as const)("%s 地形修正后的雾区覆盖同步到实际飞行和雷达", model => {
    const fog = { ...storm, kind: "FOG" as const };
    const terrain = missionTerrain(mission, model);
    const grid = weatherMosaic(fog, terrain, 0);
    const plain = weatherMosaic(fog, flat, 0);
    const i = grid.levels.findIndex((value, n) => !!value !== !!plain.levels[n]);
    expect(i).toBeGreaterThanOrEqual(0);
    const position = {
      x: fog.x + (i % grid.columns + .5) * fog.width / grid.columns,
      y: fog.y + (Math.floor(i / grid.columns) + .5) * fog.height / grid.rows,
    };
    const aircraft = { ...mission.aircraft, position };
    const speed = grid.levels[i] ? .85 : 1;
    const normal = advanceFlight(aircraft, mission.route, { elapsedMs: 0, seed: mission.seed, weather: [] }, 1, model);
    const actual = advanceFlight(aircraft, mission.route, { elapsedMs: 0, seed: mission.seed, weather: [fog] }, 1, model);
    expect(actual.aircraft.speed).toBeCloseTo(normal.aircraft.speed * speed);
    expect(mosaicSpeedFactor(position, [fog], terrain, 0)).toBe(speed);
    const factors = calculateDetectionFactors(mission.radars[0], aircraft, terrain, [fog], 0);
    expect(factors.weather).toBe(grid.levels[i] ? fog.detectionFactor : 1);
  });

  it.each(["F-117", "F-35A"] as const)("%s 实际速度、仪表和探测使用同一覆盖区，空白边角无影响", model => {
    const cells = [storm, { ...storm, kind: "CLOUD" as const, detectionFactor: .8 }];
    const normal = advanceFlight(mission.aircraft, mission.route, { elapsedMs: 0, seed: mission.seed, weather: [] }, 1, model).aircraft.speed;
    for (const [position, speed, weather] of [
      [{ x: 100.1, y: 200.1 }, 1, 1],
      [{ x: 200, y: 280 }, .7, .48],
    ] as const) {
      const aircraft = { ...mission.aircraft, position };
      expect(mosaicSpeedFactor(position, cells, flat, 0)).toBe(speed);
      expect(advanceFlight(aircraft, mission.route, { elapsedMs: 0, seed: mission.seed, weather: cells }, 1, model).aircraft.speed).toBeCloseTo(normal * speed);
      expect(calculateDetectionFactors(mission.radars[0], aircraft, { elevation: () => 0 }, cells, 0).weather).toBeCloseTo(weather);
    }
  });

  it.each(["CLOUD", "FOG", "RAIN", "STORM"] as const)("%s 内部持续变化，跳时、倒放与读档一致", initialKind => {
    const cell = { ...storm, initialKind, phaseSeconds: 0, evolutionPeriodSeconds: 60 };
    const at = (ms: number) => weatherMosaic(advanceWeather([cell], ms)[0], flat, ms).levels;
    const start = at(0);
    const later = at(8000);
    expect(later.filter((v, i) => start[i] !== v).length).toBeGreaterThan(start.length * .2);
    expect(at(330000)).not.toEqual(later);
    expect(at(8000)).toEqual(later);
    const restored = JSON.parse(JSON.stringify(advanceWeather([cell], 8000)[0]));
    expect(weatherMosaic(restored, flat, 8000).levels).toEqual(later);
    const left = at(8499.99), right = at(8500.01);
    expect(left.filter((v, i) => right[i] !== v).length).toBeLessThan(3);
  });

  it("五个换型节点的颜色依据、形状、速度和探测均按同一进度连续过渡", () => {
    const cell = { ...storm, initialKind: "CLOUD" as const, phaseSeconds: 5, evolutionPeriodSeconds: 60 };
    const kinds = ["CLOUD", "RAIN", "STORM", "RAIN", "FOG", "CLOUD"];
    const at = (ms: number) => {
      const [current] = advanceWeather([cell], ms);
      return { phase: weatherPhase(current, ms), levels: weatherMosaic(current, flat, ms).levels };
    };
    for (let i = 1; i < kinds.length; i++) {
      const t = i * 60000 - 5000;
      const a = at(t - 8000), mid = at(t), b = at(t + 8000);
      expect(mid.phase).toMatchObject({ from: kinds[i - 1], to: kinds[i], blend: .5 });
      expect(mid.phase.speed).toBeCloseTo((a.phase.speed + b.phase.speed) / 2);
      const left = at(t - .01), right = at(t + .01);
      expect(left.phase.detection).toBeCloseTo(right.phase.detection, 5);
      expect(left.phase.speed).toBeCloseTo(right.phase.speed, 5);
      expect(left.levels.filter((v, j) => right.levels[j] !== v).length).toBeLessThan(3);
    }
  });
});

it("雨转风暴中点按一次天气效果结算，飞行、仪表和探测保持一致", () => {
  const elapsedMs = 60000;
  const weather = advanceWeather([{ ...storm, initialKind: "RAIN", phaseSeconds: 0, evolutionPeriodSeconds: 60 }], elapsedMs);
  const cell = weather[0];
  const field = terrainFor(mission.seed);
  const { columns, rows, levels } = weatherMosaic(cell, field, elapsedMs);
  const i = levels.findIndex(v => v >= 4);
  expect(i).toBeGreaterThanOrEqual(0);
  const position = {
    x: cell.x + (i % columns + .5) * cell.width / columns,
    y: cell.y + (Math.floor(i / columns) + .5) * cell.height / rows,
  };
  const aircraft = { ...mission.aircraft, position };
  const flight = advanceFlight(aircraft, mission.route, { seed: mission.seed, elapsedMs, weather }, 1, "F-117");
  expect(mosaicSpeedFactor(position, weather, field, elapsedMs)).toBeCloseTo(.75);
  expect(flight.aircraft.speed).toBeCloseTo(3.6 * .75);
  const factors = calculateDetectionFactors(mission.radars[0], aircraft, field, weather, elapsedMs);
  const rain = .8 - .18 * cell.baseIntensity;
  const heavy = .66 - .21 * cell.baseIntensity;
  expect(factors.weather).toBeCloseTo((rain + heavy) / 2);
});
