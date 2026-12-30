import { useReducer } from "react";
import { createRun, gameReducer } from "./gameReducer";
import { loadRunProgress, saveRunProgress } from "./gamePersistence";
import { useCampaignSave, useMissionClock } from "../../../tactical/src/game/useMissionClock";

export function useGameController(generation: 2 | 3 = 2) {
  const [state, dispatch] = useReducer(
    gameReducer,
    undefined, () => loadRunProgress(generation) ?? createRun(),
  );
  useCampaignSave(state, value => saveRunProgress(value, generation));
  const simulation = useMissionClock(state.currentMission?.status === "RUNNING", (deltaSeconds, steps) => {
    for (let i = 0; i < steps; i++) dispatch({ type: "TICK", deltaSeconds });
  });
  return { state, dispatch, simulation };
}
