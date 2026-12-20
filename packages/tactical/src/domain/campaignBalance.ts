/** 任务网络的持久收益参数集中在此处，避免结算、最终战与说明文案各自维护数值。 */
export const campaignBalance = {
  /** 两级情报权限各由一次 INTEL 解锁，任务网络不得生成没有新奖励的第三次行动。 */
  maxIntelMissions: 2,
  seadRadarCoverageMultiplier: 0.9,
  radarCoverageFloor: 0.55,
  commandCoordinationMultiplier: 0.65,
  commanderCoordinationFloor: 0.45,
  strikeRadarScanRateMultiplier: 0.9,
  radarScanRateFloor: 0.65,
} as const;
