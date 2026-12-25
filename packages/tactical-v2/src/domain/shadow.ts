import type { MissionSession, Vector2 } from "../../../tactical/src/domain/types";
import { terrainFactor, type HeightField } from "./terrain";

export interface Site {
  id: string;
  position: Vector2;
  radius: number;
  range?: number;
}

// 预览仅接收当前情报权限可见的站点。缺少覆盖估计时禁止回退到真实范围。
export function visibleSites(mission: Pick<MissionSession, "radars" | "radarIntel">, panoramic: boolean): Site[] {
  if (panoramic) return mission.radars.map(({ id, position, range }) => ({ id, position, range, radius: 0 }));
  return mission.radarIntel.flatMap(report => report.estimatedPosition ? [{
    id: report.radarId, position: report.estimatedPosition, radius: report.positionErrorRadius, range: report.estimatedRange,
  }] : []);
}

export function estimateShadow(field: HeightField, site: Site) {
  const { position, radius, range } = site;
  const origins = [position];
  if (radius > 0) {
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      origins.push({ x: position.x + radius * Math.cos(angle), y: position.y + radius * Math.sin(angle) });
    }
  }
  return (point: Vector2) => {
    if (!range || Math.hypot(point.x - position.x, point.y - position.y) > range) return "outside";
    let masked = 0;
    for (const origin of origins) {
      if (Math.hypot(point.x - origin.x, point.y - origin.y) <= range && terrainFactor(field, origin, point) < .92) masked++;
    }
    if (masked === origins.length) return "masked";
    return masked ? "uncertain" : "clear";
  };
}
