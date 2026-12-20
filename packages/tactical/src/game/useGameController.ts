import { useReducer } from "react";
import { createRun } from "../domain/factories";
import { gameReducer } from "./gameReducer";
import { loadRunProgress, saveRunProgress } from "./gamePersistence";
import { useCampaignSave, useMissionClock } from "./useMissionClock";

export function useGameController() {
  const [state, dispatch] = useReducer(gameReducer, undefined, () => loadRunProgress() ?? createRun());
  useCampaignSave(state, saveRunProgress);
  const simulation = useMissionClock(state.currentMission?.status === "RUNNING", (deltaSeconds, steps) => {
    for (let i = 0; i < steps; i++) dispatch({ type: "TICK", deltaSeconds });
  });
  return { state, dispatch, simulation };
}
