import { battlefieldSeed, type RouteState, type Vector2 } from "@usaf/tactical";
import { patrolFor, patrolPeriod } from "./patrol";
import { coastMap, layoutFor, type CoastLayout, type CoastVersion } from "@usaf/sim-core";
import type { FlightFrame } from "./sorties";

export const deckIds = ["B-01", "B-02", "B-03", "B-04"] as const;

// 从战场时刻计算舰位，读档、倍速与复盘无需另存积分状态。
type DeckField = { seed: string; elapsedMs: number; coastLayout?: CoastLayout; coastVersion?: CoastVersion };
export function carrierAt(field: DeckField, elapsedMs = field.elapsedMs) {
  if (field.coastLayout) return patrolFor(field.seed, field.coastLayout, field.coastVersion ?? 1).locate(elapsedMs);
  // 旧档固定西岸巡航，保留原始轨迹及时间相位。
  const phase = elapsedMs * 2 * Math.PI / patrolPeriod;
  return {
    position: { x: 115 + 38 * Math.cos(phase), y: 500 - 185 * Math.sin(phase) },
    heading: Math.atan2(-38 * Math.sin(phase), 185 * Math.cos(phase)),
  };
}

export function coastalPlacement(seed: string) {
  const layout = layoutFor(seed), key = battlefieldSeed(seed);
  const map = coastMap(key, layout);
  const { points } = patrolFor(key, layout);
  return {
    layout, coastVersion: map.version,
    coordinateRatio: [.12, .88] as const,
    base: points[0],
    minimumBaseDistance: 420,
    // 距离在线段两端取最大值。检查整圈顶点，给直接往返预留航程。
    acceptsTarget: ({ x, y }: Vector2) => map.distance(x, y) > 56 &&
      points.every(p => (p.x - x) ** 2 + (p.y - y) ** 2 < 940 ** 2),
    acceptsRadar: ({ x, y }: Vector2) => map.distance(x, y) > 4,
  };
}

function anchor(route: RouteState, position: Vector2, onDeck: boolean): RouteState {
  return { ...route, waypoints: route.waypoints.map(point =>
    point.kind === "RECOVERY" || (onDeck && point.kind === "INSERTION") ? { ...point, position } : point) };
}

// 各代只提供时钟和机群，战役编制及结算仍由所在篇章维护。
export function moveDeck<Id extends string>(op: {
  battlefield: DeckField; frames: FlightFrame<Id>[];
}, dt: number) {
  const { position } = carrierAt(op.battlefield, op.battlefield.elapsedMs + dt * 1000);
  const frames = op.frames.map(frame => {
    if (frame.flight) return { ...frame, flight: { ...frame.flight, route: anchor(frame.flight.route, position, false) } };
    if (frame.phase !== "ready" || !frame.plannedRoute) return frame;
    return { ...frame, plannedRoute: anchor(frame.plannedRoute, position, true),
      parked: frame.parked && { ...frame.parked, position } };
  });
  return { origin: position, frames };
}
