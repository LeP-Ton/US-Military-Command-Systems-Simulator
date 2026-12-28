import { describe, expect, it } from "vitest";
import { labelBox } from "./labels";

describe("卫星图标注", () => {
  it("目标和重合航点的标注分居两侧，留出标记中心", () => {
    const center = { x: 185, y: 185, width: 20, height: 20 };
    const target = labelBox(195, 195, 56, 18, 390, [center]);
    const waypoint = labelBox(195, 195, 22, 17, 390, [center, target]);
    expect(target.x).toBeGreaterThan(205);
    expect(waypoint.x + waypoint.width).toBeLessThan(185);
  });

  it("靠近四角的长标注不会被正方形画布裁掉", () => {
    for (const side of [320, 390, 658]) {
      for (const x of [0, side]) for (const y of [0, side]) {
        const box = labelBox(x, y, 200, 17, side, []);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(side);
        expect(box.y + box.height).toBeLessThanOrEqual(side);
      }
    }
  });

  it("两侧占用时纵向错开，不覆盖已有文字", () => {
    const row = { x: 0, y: 184, width: 390, height: 22 };
    const label = labelBox(195, 195, 72, 18, 390, [row]);
    expect(label.y + label.height < row.y || label.y > row.y + row.height).toBe(true);
  });
});
