import { deployTargetRadars } from "./targetDefense";
import { SeededRandom } from "../core/SeededRandom";
import { createRadarOperatorState } from "./radarOperatorAI";
import type { MissionNodeType, MissionSession, MissionTarget, RadarState, Vector2 } from "./types";

export interface FinalStrikeContext {
  completedNodeTypes: MissionNodeType[];
  targets?: readonly MissionTarget[];
  bases?: readonly Vector2[];
  acceptsRadar?: (point: Vector2) => boolean;
}

/** 根据整个 Campaign 的既成结果组装最终防空体系。 */
export function applyFinalStrikeDefense(
  mission: MissionSession,
  context: FinalStrikeContext,
): MissionSession {
  const completed = new Set(context.completedNodeTypes);
  const random = new SeededRandom(`${mission.seed}:FINAL-DEFENSE`);
  const averageRange = mission.radars.reduce((sum, radar) => sum + radar.range, 0)
    / Math.max(1, mission.radars.length);
  const notes: string[] = ["最终目标启用分层防空戒备"];

  const guard: RadarState = {
    id: "FINAL-GUARD", type: "FIRE_CONTROL", position: mission.target.position,
    range: averageRange * 0.92, sweepAngleDegrees: random.range(0, 360),
    scanAccumulatorSeconds: 0, scanCount: 0, operator: createRadarOperatorState(),
  };
  const radars = deployTargetRadars(mission.seed, [...mission.radars, guard],
    context.targets ?? [mission.target], context.bases, undefined, context.acceptsRadar);
  notes.push("目标区后备火控雷达上线");

  if (completed.has("COMMAND_STRIKE")) notes.push("指挥打击战果削弱最终指挥链");
  if (completed.has("INTEL")) notes.push("情报战果已核实最终目标雷达坐标与型号");

  return {
    ...mission,
    radars,
    finalStrikeNotes: notes,
  };
}
