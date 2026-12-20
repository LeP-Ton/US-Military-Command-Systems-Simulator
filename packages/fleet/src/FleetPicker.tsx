import type { Caption } from "@usaf/sim-core";
import { useI18n } from "@usaf/tactical";
import type { FlightPhase } from "./management";

const phases: Record<FlightPhase, Caption> = {
  ready: ["待命", "Ready"], outbound: ["出动", "Outbound"], returning: ["返航", "Returning"],
  waiting: ["待整备", "Queued"], servicing: ["整备", "Servicing"], lost: ["损失", "Lost"],
};

export function FleetPicker<Id extends string>({ frames, selected, onSelect }: {
  frames: readonly { id: Id; phase: FlightPhase }[];
  selected: Id;
  onSelect: (id: Id) => void;
}) {
  const { language } = useI18n();
  return <div className="fleet-pick">
    {frames.map((item) => <button key={item.id} type="button" aria-pressed={item.id === selected}
      onClick={() => onSelect(item.id)}>{item.id} · {phases[item.phase][language === "zh" ? 0 : 1]}</button>)}
  </div>;
}
