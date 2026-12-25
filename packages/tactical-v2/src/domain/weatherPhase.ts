import type { WeatherCell, WeatherKind } from "../../../tactical/src/domain/types";
import { kindFactor, speedFactors, weatherCycle } from "../../../tactical/src/domain/weatherSystem";
import { mix, smooth } from "./weatherDensity";

const halfWindow = 8;

export interface WeatherPhase {
  from: WeatherKind;
  to: WeatherKind;
  blend: number;
  speed: number;
  detection: number;
}

// 原换型时刻是过渡的中点。首个周期没有上一种天气，不能在开局引入额外的过渡。
export function weatherPhase(cell: WeatherCell, elapsedMs: number): WeatherPhase {
  const time = elapsedMs / 1000 + cell.phaseSeconds;
  const period = cell.evolutionPeriodSeconds;
  const boundary = Math.round(time / period);
  const offset = time - boundary * period;
  if (!boundary || Math.abs(offset) >= halfWindow) {
    return { from: cell.kind, to: cell.kind, blend: 0, speed: speedFactors[cell.kind], detection: cell.detectionFactor };
  }
  const index = weatherCycle.indexOf(cell.initialKind) + boundary;
  const from = weatherCycle[(index - 1) % weatherCycle.length];
  const to = weatherCycle[index % weatherCycle.length];
  const blend = smooth((offset + halfWindow) / (2 * halfWindow));
  const intensity = Math.max(.15, Math.min(1, cell.baseIntensity + .22 * Math.sin(2 * Math.PI * time / period)));
  return {
    from, to, blend,
    speed: mix(speedFactors[from], speedFactors[to], blend),
    detection: mix(kindFactor(from, intensity), kindFactor(to, intensity), blend),
  };
}
