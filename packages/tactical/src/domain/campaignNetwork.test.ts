import { describe, expect, it } from "vitest";
import { buildNetwork, playable, recordOutcome, restoreProgress } from "./campaignNetwork";

describe("公共任务网络", () => {
  const layers = [["a", "b"], ["c", "d", "e"], ["f"]];
  it("所有可选路径只连接下一层，失败可改选，成功后同层全部关闭", () => {
    const initial = { completed: [] as string[], failed: [] as string[] };
    const graph = buildNetwork(layers, initial);
    expect(graph.edges).toHaveLength(9);
    expect(graph.nodes.filter(playable).map((node) => node.id)).toEqual(layers[0]);
    const retry = recordOutcome(initial, "a", false);
    expect(buildNetwork(layers, retry).nodes[0].status).toBe("FAILED");
    for (const first of layers[0]) {
      const done = recordOutcome(retry, first, true);
      const next = buildNetwork(layers, done);
      expect(next.nodes.filter(playable).map((node) => node.id)).toEqual(
        next.edges.filter((edge) => edge.from === first).map((edge) => edge.to));
      expect(next.nodes.filter((node) => node.status === "EXPIRED")).toHaveLength(1);
      expect(recordOutcome(done, first, true)).toEqual(done);
      for (const second of layers[1]) {
        const final = recordOutcome(done, second, true);
        expect(buildNetwork(layers, final).nodes.filter(playable).map((node) => node.id)).toEqual(["f"]);
        expect(buildNetwork(layers, recordOutcome(final, "f", true)).nodes.some(playable)).toBe(false);
      }
    }
  });

  it("拒绝空阶段和重复任务编号", () => {
    expect(() => buildNetwork([["a"], []])).toThrow();
    expect(() => buildNetwork([["a"], ["a"]])).toThrow();
  });

  it("保留旧存档同层已完成的任务及旧终局规划", () => {
    const legacy = JSON.parse('{"completed":["a","b"]}');
    const resumed = restoreProgress(layers, legacy, "f");
    const graph = buildNetwork(layers, resumed);
    expect(graph.nodes.map((node) => node.status)).toEqual(["COMPLETED", "COMPLETED", "AVAILABLE"]);
    expect(restoreProgress(layers, resumed)).toEqual(resumed);
  });
});
