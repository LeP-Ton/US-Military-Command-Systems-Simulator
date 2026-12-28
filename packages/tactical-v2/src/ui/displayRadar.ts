import type { MissionSession } from "../../../tactical/src/domain/types";
import type { LocaleCatalog } from "../../../tactical/src/i18n/I18n";
import type { DisplayRadar } from "../edition";

export function displayRadars(mission: Pick<MissionSession, "radars" | "radarIntel">,
  panoramic: boolean, copy: LocaleCatalog): DisplayRadar[] {
  if (panoramic) return mission.radars.map(radar => ({
    id: radar.id, type: radar.type, position: radar.position, range: radar.range, radius: 0,
    assessment: copy.enums.operatorMode[radar.operator.mode], confirmed: true, sweep: radar.sweepAngleDegrees,
  }));
  return mission.radarIntel.flatMap(report => report.estimatedPosition ? [{
    id: report.radarId, type: report.radarType, position: report.estimatedPosition,
    radius: report.positionErrorRadius, range: report.estimatedRange,
    confirmed: report.level === "CONFIRMED" && report.positionErrorRadius === 0,
    assessment: copy.enums.radarIntelLevel[report.level],
  }] : []);
}
