import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createGameEvent, createMission } from "../domain/factories";
import { gameAudio } from "./gameAudio";
import { useGameAudio } from "./useGameAudio";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("选中待命机时仍播报机群告警，其他飞机脱险不应解除剩余威胁", () => {
  const sync = vi.spyOn(gameAudio, "syncMission");
  const play = vi.spyOn(gameAudio, "playEvent");
  const mission = createMission("FLEET-ALARM");
  const { rerender } = renderHook(({ field, locked }) => useGameAudio(field, locked ? "LOCKED" : undefined),
    { initialProps: { field: mission, locked: true } });
  expect(sync).toHaveBeenLastCalledWith("RUNNING", "LOCKED");
  const event = createGameEvent(mission, "MISSILE_DEFEATED", {}, "A-02");
  const next = { ...mission, events: [event] };
  rerender({ field: next, locked: true });
  expect(play).toHaveBeenCalledWith(event);
  expect(sync.mock.invocationCallOrder.at(-1)).toBeGreaterThan(play.mock.invocationCallOrder[0]);
  expect(sync).toHaveBeenLastCalledWith("RUNNING", "LOCKED");
  rerender({ field: next, locked: false });
  expect(sync).toHaveBeenLastCalledWith("PLANNING", "UNDETECTED");
});
