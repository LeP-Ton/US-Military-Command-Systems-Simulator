import { describe, expect, it } from "vitest";
import { createFleetBattlefield, createFlightPlan, createSortie } from "@usaf/tactical";
import { advanceFleet, depart, readyFrame, recallFleet, scheduleService, type FleetFrame } from "./management";
import type { Sortie } from "@usaf/tactical";

describe("公共机群管理", () => {
  it("多机同拍命中不重复扣减耐久，每机独立记录出动与回收", () => {
    const field = createFleetBattlefield("FLEET");
    const point = { x: 210, y: 215 };
    const target = { id: "T", position: point, attackRadius: 50, destroyed: false };
    const frames = ["1", "2"].map((id) => depart<FleetFrame<Sortie>>(
      readyFrame(id), createSortie(createFlightPlan(point, point, point)),
    ));
    const integrity = { T: 1 };
    const step = advanceFleet({
      field, targets: [target], frames, integrity, tick: 1, dt: 1,
      assignment: (f) => f.flight && { sortie: f.flight, objective: "T" },
      updateFlight: (f, flight) => ({ ...f, flight }),
      land: (_, landed) => landed,
    });
    expect(step.integrity.T).toBe(0);
    expect(integrity.T).toBe(1);
    expect(step.landings).toHaveLength(2);
    expect(step.frames.every((f) => f.phase === "waiting" && f.sorties === 1)).toBe(true);
    expect(frames.every((f) => f.phase === "outbound")).toBe(true);
  });

  it("召回保留已返航航线和待命飞机，仅重定向出动中的飞机", () => {
    const frames: FleetFrame<string>[] = [
      depart<FleetFrame<string>>(readyFrame("1"), "出动"),
      depart<FleetFrame<string>>(readyFrame("2"), "原回收点", true),
      readyFrame("3"),
    ];
    const recalled = recallFleet(frames, (frame) => ({ ...frame, flight: "新回收点" }));
    expect(recalled[0]).toMatchObject({ phase: "returning", flight: "新回收点" });
    expect(recalled[1]).toBe(frames[1]);
    expect(recalled[2]).toBe(frames[2]);
  });

  it("整备按入队时间和本地资源分配，其他基地和已占用席位不进入队列", () => {
    const frames: FleetFrame[] = [3, 1, 2, 0].map((queuedAt) => ({
      ...readyFrame(String(queuedAt)), queuedAt, phase: queuedAt ? "waiting" : "servicing",
    }));
    const first = scheduleService(frames, 3, 24, (f) => f.id !== "1", 1);
    expect(first.count).toBe(1);
    expect(first.frames.map((f) => f.phase)).toEqual(["waiting", "waiting", "servicing", "servicing"]);
    expect(scheduleService(first.frames, 2, 24).count).toBe(0);
    expect(scheduleService(frames, 4, 24, undefined, 0).count).toBe(0);
    expect(frames[2].phase).toBe("waiting");
  });
});
