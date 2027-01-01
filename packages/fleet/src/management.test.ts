import { describe, expect, it } from "vitest";
import { createFleetBattlefield, createFlightPlan, createSortie } from "@usaf/tactical";
import { advanceFleet, depart, f35aMissionOutcome, readyFrame, type FleetFrame } from "./management";
import type { Sortie } from "@usaf/tactical";

describe("公共机群管理", () => {
  it("全损且目标全毁时两款 F-35 均判胜", () => {
    const lost: FleetFrame[] = [{ ...readyFrame("01"), phase: "lost" }];
    expect(f35aMissionOutcome(lost, true)).toBe("SUCCESS");
    expect(f35aMissionOutcome(lost, false)).toBe("FAILED");
    expect(f35aMissionOutcome([readyFrame("01")], false)).toBeUndefined();
  });

  it("沿途攻击只对启用它的架次生效，指定其他目标或转场不会误击", () => {
    const point = { x: 150, y: 500 };
    const frames = ["指定目标", "转场", "沿途攻击"].map((id) => depart<FleetFrame<Sortie>>(
      readyFrame(id), createSortie(createFlightPlan(point, undefined, { x: 850, y: 500 }), "F-35B"), id === "转场",
    ));
    const targets = [
      { id: "near", position: point, attackRadius: 50, destroyed: false },
      { id: "far", position: { x: 650, y: 500 }, attackRadius: 50, destroyed: false },
    ];
    const step = advanceFleet({
      model: "F-35B", field: createFleetBattlefield("ROUTE"), targets, frames, integrity: { near: 3, far: 1 }, dt: 0.05,
      assignment: (frame) => frame.flight && {
        sortie: frame.flight, objective: frame.id === "指定目标" ? "far" : undefined, attackAlongRoute: frame.id === "沿途攻击",
      },
      updateFlight: (frame, flight) => ({ ...frame, flight }),
      land: (_, landed) => landed,
    });
    expect(step.frames.map((frame) => frame.flight?.aircraft.payloadRemaining)).toEqual([1, 1, 0]);
    expect(step.integrity).toEqual({ near: 2, far: 1 });
  });

  it("多机同拍命中不重复扣减耐久，每机独立记录出动与回收", () => {
    const field = createFleetBattlefield("FLEET");
    const point = { x: 210, y: 215 };
    const target = { id: "T", position: point, attackRadius: 50, destroyed: false };
    const frames = ["1", "2"].map((id) => depart<FleetFrame<Sortie>>(
      readyFrame(id), createSortie(createFlightPlan(point, point, point), "F-35A"),
    ));
    const integrity = { T: 1 };
    const step = advanceFleet({
      model: "F-35A", field, targets: [target], frames, integrity, dt: 1,
      assignment: (f) => f.flight && { sortie: f.flight, objective: "T" },
      updateFlight: (f, flight) => ({ ...f, flight }),
      land: (_, landed) => landed,
    });
    expect(step.integrity.T).toBe(0);
    expect(integrity.T).toBe(1);
    expect(step.landings).toHaveLength(2);
    expect(step.frames.every((f) => f.phase === "ready" && f.sorties === 1)).toBe(true);
    expect(frames.every((f) => f.phase === "outbound")).toBe(true);
  });
});
