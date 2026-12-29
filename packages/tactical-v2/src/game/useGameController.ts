import { useReducer } from "react";
import { useEdition } from "../edition";
import { createRun, gameReducer, type GameAction } from "./gameReducer";
import { loadRunProgress, saveRunProgress } from "./gamePersistence";
import { useCampaignSave, useMissionClock } from "../../../tactical/src/game/useMissionClock";

export function useGameController(generation: 2 | 3 = 2) {
  const { satellite } = useEdition();
  const [state, dispatch] = useReducer(
    (run: ReturnType<typeof createRun>, action: GameAction) => gameReducer(run, action, satellite?.terrain),
    undefined, () => loadRunProgress(generation) ?? createRun(),
  );
  useCampaignSave(state, value => saveRunProgress(value, generation));
  const simulation = useMissionClock(state.currentMission?.status === "RUNNING", (deltaSeconds, steps) => {
    for (let i = 0; i < steps; i++) dispatch({ type: "TICK", deltaSeconds });
  });
  return { state, dispatch, simulation };
}
