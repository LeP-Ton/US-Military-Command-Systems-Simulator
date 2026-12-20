import { useI18n, type ThreatStage } from "@usaf/tactical";
import type { FlightPhase } from "./management";

export function FleetPicker<Id extends string, F extends { id: Id; phase: FlightPhase }>({ frames, selected, onSelect, isPlanned, threat }: {
  frames: readonly F[];
  selected: Id;
  onSelect: (id: Id) => void;
  threat?: (frame: F) => ThreatStage | undefined;
  isPlanned?: (frame: F) => boolean;
}) {
  const { copy } = useI18n();
  return <div className="fleet-pick">
    {frames.map((item) => {
      const stage = threat?.(item);
      const alert = stage === "LOCKED" || stage === "MISSILE_INBOUND" ? stage : undefined;
      const status = isPlanned ? (isPlanned(item) ? copy.fleet.planned : copy.fleet.unplanned) : copy.fleet[item.phase];
      return <button key={item.id} type="button" aria-pressed={item.id === selected}
        data-threat={alert} onClick={() => onSelect(item.id)}>
        {item.id} · {status}
        {alert && <strong>{copy.enums.threatStage[alert]}</strong>}
      </button>;
    })}
  </div>;
}
