import { gameConfig } from "../config/gameConfig";
import { SeededRandom } from "../core/SeededRandom";
import { deployTargetRadars } from "../domain/targetDefense";
import { distanceBetween } from "../domain/missionRules";
import { createCommanderState } from "../domain/airDefenseCommander";
import { mapToSimulationPosition } from "../domain/mapCoordinates";
import { createRadarOperatorState } from "../domain/radarOperatorAI";
import { generateWeatherForecast } from "../domain/weatherSystem";
import { radarTypeProfiles } from "../domain/radarTypes";
import type { ExtractionArea, RadarState, RadarType, TerrainZone, Vector2, WeatherCell } from "../domain/types";

export interface GeneratedMissionContent {
  terrain: TerrainZone[];
  weather: WeatherCell[];
  weatherForecast: ReturnType<typeof generateWeatherForecast>;
  radars: RadarState[];
  targetPosition: { x: number; y: number };
  extractionArea: ExtractionArea;
  commander: ReturnType<typeof createCommanderState>;
}

/** 撤离区使用独立随机流，新增或调整其他任务内容时不会改变已生成的撤离位置。 */
export function generateExtractionArea(seed: string): ExtractionArea {
  const random = new SeededRandom(`${seed}:EXTRACTION`);
  const center = random.pick(gameConfig.mission.extractionCenters);
  const simulationCenter = mapToSimulationPosition(center);
  const size = gameConfig.mission.extractionSize;
  return {
    x: simulationCenter.x - size / 2,
    y: simulationCenter.y - size / 2,
    width: size,
    height: size,
  };
}

export function generateMissionContent(seed: string): GeneratedMissionContent {
  const random = new SeededRandom(`${seed}:MISSION-CONTENT`);
  const bounds = targetBounds();
  const terrainCount = random.integer(2, 4);
  const radarCount = random.integer(3, 5);
  const weatherCount = random.integer(1, 2);
  const terrain = Array.from({ length: terrainCount }, (_, index): TerrainZone => ({
    id: `RIDGE-${index + 1}`,
    kind: "MOUNTAIN",
    x: random.range(170, 760),
    y: random.range(210, 760),
    width: random.range(120, 230),
    height: random.range(90, 180),
    detectionFactor: random.range(0.35, 0.58),
  }));
  const weather = Array.from({ length: weatherCount }, (_, index): WeatherCell => {
    const kind = random.pick(["CLOUD", "RAIN", "STORM", "FOG"] as const);
    const x = random.range(120, 760);
    const y = random.range(120, 760);
    const width = random.range(140, 260);
    const height = random.range(120, 230);
    const baseIntensity = random.range(0.35, 0.85);
    return {
      id: `WEATHER-${index + 1}`,
      kind,
      initialKind: kind,
      x, y, width, height,
      detectionFactor: 1,
      origin: { x, y },
      baseSize: { width, height },
      velocity: { x: random.range(-1.8, 1.8), y: random.range(-1.8, 1.8) },
      baseIntensity,
      phaseSeconds: random.range(0, 35),
      evolutionPeriodSeconds: random.range(55, 95),
    };
  });
  const typeSequence: readonly RadarType[] = ["EARLY_WARNING", "ACQUISITION", "FIRE_CONTROL"];
  const radars = Array.from({ length: radarCount }, (_, index): RadarState => {
    const type = typeSequence[index % typeSequence.length]!;
    const profile = radarTypeProfiles[type];
    // 沿用原任务随机序列的两个取样位，避免改变后续雷达参数和原目标坐标。
    random.next();
    random.next();
    return {
      id: `${type === "EARLY_WARNING" ? "EW" : type === "ACQUISITION" ? "ACQ" : "FC"}-${String(index + 1).padStart(2, "0")}`,
      type,
      position: { x: 0, y: 0 },
      range: random.range(...profile.range),
      sweepAngleDegrees: random.range(0, 360),
      scanAccumulatorSeconds: 0,
      scanCount: 0,
      operator: createRadarOperatorState(),
    };
  });
  const targetPosition = { x: random.range(...bounds.x), y: random.range(...bounds.y) };
  const target = { id: "COMMAND-BUNKER", position: targetPosition, attackRadius: gameConfig.mission.attackRadius };
  return {
    terrain,
    weather,
    weatherForecast: generateWeatherForecast(seed, weather),
    radars: deployTargetRadars(seed + "-M01", radars, [target]),
    targetPosition,
    extractionArea: generateExtractionArea(seed),
    commander: createCommanderState(),
  };
}

function targetBounds([min, max]: readonly [number, number] = gameConfig.mission.targetCoordinateRatio) {
  const range = (size: number) => [size * min, size * max] as const;
  return { x: range(gameConfig.world.width), y: range(gameConfig.world.height) };
}

export interface TargetPlacement {
  coordinateRatio: readonly [number, number];
  base: Vector2;
  minimumBaseDistance: number;
  acceptsTarget?: (point: Vector2) => boolean;
  acceptsRadar?: (point: Vector2) => boolean;
}

// 配置了独立选址范围时，首目标也从该范围取样。专用随机流避免改变基础地形和天气。
export function generateTargetPositions(seed: string, first: Vector2, count: number, placement?: TargetPlacement) {
  const bounds = targetBounds(placement?.coordinateRatio);
  const points: Vector2[] = [];
  const allowed = (point: Vector2) => (!placement || distanceBetween(point, placement.base) >= placement.minimumBaseDistance)
    && (placement?.acceptsTarget?.(point) ?? true)
    && points.every((other) => distanceBetween(point, other) >= gameConfig.mission.targetSpacing);
  if (!placement && count > 0) points.push(first);
  if (points.length === count) return points;
  const corners = bounds.x.flatMap((x) => bounds.y.map((y) => ({ x, y })));
  // 岸线或航程限制可能排除四角，按固定次序补查内部网格。
  if (placement?.acceptsTarget) {
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      corners.push({ x: bounds.x[0] + i * (bounds.x[1] - bounds.x[0]) / 8,
        y: bounds.y[0] + j * (bounds.y[1] - bounds.y[0]) / 8 });
    }
  }
  const extra = new SeededRandom(seed + ":ADDITIONAL-TARGETS");
  while (points.length < count) {
    const random = points.length ? extra : new SeededRandom(seed + ":FIRST-TARGET");
    const candidates = Array.from({ length: 32 }, () => ({ x: random.range(...bounds.x), y: random.range(...bounds.y) }));
    const next = candidates.find(allowed) ?? corners.find(allowed);
    if (!next) throw new Error("地图目标区无法满足基地距离与目标间距");
    points.push(next);
  }
  return points;
}
