export const gameConfig = {
  /** 玩家地图坐标以左下角为原点；Canvas 内部坐标在领域边界统一转换。 */
  world: {
    width: 1000,
    height: 1000,
    gridStep: 100,
  },
  aircraft: {
    /** 玩家地图坐标。 */
    insertionPoint: { x: 100, y: 100 },
    /** 每模拟秒飞行的地图单位，独立于开发环境的时钟倍率。 */
    speed: { "F-117": 3.6, "F-35A": 4.5, "F-35B": 4.3 },
    /** 各机型满油后可飞行的地图单位。 */
    fuelCapacityDistance: { "F-117": 2000, "F-35A": 2600, "F-35B": 2000 },
    /** 单次雷达发现判定使用的机型倍率。 */
    radarDetectionMultiplier: { "F-117": 1, "F-35A": 0.9, "F-35B": 1 },
    waypointArrivalRadius: 5,
  },
  loop: {
    stepsPerSecond: 60,
  },
  interaction: {
    waypointHitRadius: 18,
  },
  radar: {
    // 先尝试地图内圈，贴边目标和前进基地发生冲突时允许沿目标周围向外寻找。
    deployment: {
      edgeRatio: 0.2,
      targetClearance: 60,
      spacing: 100,
      fireControlSpacing: 150,
      coverageMargin: 20,
    },
    baseDetectionProbability: 0.46,
    contactLifetimeMs: 8000,
    minErrorRadius: 16,
    maxErrorRadius: 85,
    operatorDecisionIntervalSeconds: 0.5,
    focusedContactMemoryMs: 4500,
    // 活动 Contact 只保留 8 秒，扇区搜索记忆与该事实来源保持一致。
    sectorContactMemoryMs: 8000,
    sharedContactMemoryMs: 4500,
  },
  /** Tier 0 有限情报使用固定规则，逐雷达差异仍由 Mission Seed 确定生成。 */
  intel: {
    revealProbability: 0.9,
    confidenceRange: [0.6, 0.88] as const,
    positionErrorRadiusRange: [50, 70] as const,
    rangeErrorRatio: 0.08,
  },
  belief: {
    gridSize: 24,
    propagationIntervalSeconds: 0.25,
    diffusionRate: 0.16,
    decayRate: 0.992,
    evidencePersistence: 0.42,
    maxEstimatedSpeed: 18,
    velocityObservationWindowMs: 12000,
    velocityMinimumSpanMs: 1000,
    velocitySmoothing: 0.3,
    velocityDecayRate: 0.94,
    maximumObservationCount: 48,
    maximumBeliefAgeMs: 12000,
    minimumPeakProbability: 0.003,
    minimumTotalProbability: 0.03,
    heatmapReferencePeakProbability: 0.05,
    heatmapReferenceTotalProbability: 0.3,
    heatmapValidOpacityFloor: 0.45,
    heatmapInvalidOpacityMultiplier: 0.18,
    heatmapMinimumOpacity: 0.02,
  },
  awareness: {
    contactGain: 16,
    signalGain: 7,
    decayPerSecond: 0.22,
    suspiciousThreshold: 18,
    searchingThreshold: 42,
    huntingThreshold: 72,
  },
  commander: {
    decisionIntervalSeconds: 1,
    maximumBearingErrorDegrees: 32,
  },
  engagement: {
    suspectedThreshold: 16,
    trackedThreshold: 42,
    lockedThreshold: 72,
    launchThreshold: 100,
    contactGain: 12,
    decayPerSecond: 14,
    missileGuidanceBreakThreshold: 32,
    missileFlightSeconds: 8,
  },
  mission: {
    attackRadius: 50,
    attackAwarenessGain: 34,
    targetCoordinateRatio: [0.3, 0.7] as const,
    targetSpacing: 150,
    extractionSize: 100,
    /** 玩家地图坐标，表示撤离区中心；任务生成时根据独立子 Seed 等概率选择。 */
    extractionCenters: [
      { x: 100, y: 900 },
      { x: 900, y: 900 },
      { x: 900, y: 100 },
    ] as const,
  },
  initialSeed: "ZERO-RETURN-001",
} as const;

export const simulationStepSeconds = 1 / gameConfig.loop.stepsPerSecond;

export type AircraftModel = keyof typeof gameConfig.aircraft.speed;
