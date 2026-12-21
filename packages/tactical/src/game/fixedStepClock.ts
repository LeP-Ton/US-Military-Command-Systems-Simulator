import { gameConfig } from "../config/gameConfig";

// 将绝对时间戳换算成千分之一步，再相减，避免逐帧取整在 60、144 Hz 等刷新率下累积误差。
const unitsPerStep = 1000;
const toUnits = (ms: number) => Math.round(ms * gameConfig.loop.stepsPerSecond);

export function createFixedStepClock(startMs: number) {
  let last = toUnits(startMs);
  let remainder = 0;

  return (nowMs: number, speed: number): number => {
    const now = toUnits(nowMs);
    if (now <= last) return 0;
    // 浏览器挂起或设备休眠后，单帧最多补算一秒，避免恢复时长时间阻塞。
    const elapsed = Math.min(now - last, gameConfig.loop.stepsPerSecond * unitsPerStep);
    last = now;
    const total = remainder + elapsed * speed;
    remainder = total % unitsPerStep;
    return Math.floor(total / unitsPerStep);
  };
}
