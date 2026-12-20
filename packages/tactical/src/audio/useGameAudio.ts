import { useEffect, useRef, useState } from "react";
import type { MissionSession, ThreatStage } from "../domain/types";
import { gameAudio } from "./gameAudio";

export function useGameAudio(mission: MissionSession | undefined, alarmStage?: ThreatStage) {
  const [volume, setVolumeState] = useState(0.35);
  const missionId = useRef(mission?.id);
  const lastProcessedEventId = useRef(mission?.events.at(-1)?.id);

  useEffect(() => {
    const unlock = () => void gameAudio.unlock();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      gameAudio.dispose();
    };
  }, []);

  useEffect(() => {
    if (!mission) return;
    if (missionId.current !== mission.id) {
      missionId.current = mission.id;
      lastProcessedEventId.current = mission.events.at(-1)?.id;
      return;
    }
    const previousIndex = lastProcessedEventId.current
      ? mission.events.findIndex((event) => event.id === lastProcessedEventId.current)
      : -1;
    // 事件环形截断时旧 ID 可能已消失；只消费当前尾部，避免把保留历史重复播放。
    const unprocessedEvents = previousIndex >= 0
      ? mission.events.slice(previousIndex + 1)
      : mission.events.slice(-1);
    unprocessedEvents.forEach((event) => gameAudio.playEvent(event));
    lastProcessedEventId.current = mission.events.at(-1)?.id;
  }, [mission?.events, mission?.id, mission?.status, mission?.engagement.stage]);

  useEffect(() => {
    if (!mission) {
      // 机群直接退出时不会经过结果页，必须立即停止仍在循环的告警。
      gameAudio.dispose();
      return;
    }
    // 其他飞机脱锁或损失的事件可能停止循环音，消费完事件后重新核对在空机群的最高威胁。
    gameAudio.syncMission(alarmStage ? "RUNNING" : mission.status, alarmStage ?? mission.engagement.stage);
  }, [mission?.id, mission?.events, mission?.engagement.stage, mission?.status, alarmStage]);

  const setVolume = (nextVolume: number) => {
    setVolumeState(nextVolume);
    gameAudio.setVolume(nextVolume);
  };

  return { volume, setVolume };
}
