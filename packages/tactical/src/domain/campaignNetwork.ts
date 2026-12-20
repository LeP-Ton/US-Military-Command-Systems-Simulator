import type { CampaignNodeStatus } from "./types";

export type Stages<Id extends string> = readonly (readonly Id[])[];

export interface NetworkProgress<Id extends string> {
  completed: Id[];
  failed: Id[];
  legacyStages?: Stages<Id>;
}

export function progressFromNodes(nodes: readonly { id: string; status: CampaignNodeStatus }[]) {
  return {
    completed: nodes.filter((node) => node.status === "COMPLETED").map((node) => node.id),
    failed: nodes.filter((node) => node.status === "FAILED").map((node) => node.id),
  };
}

export function playable(node?: { status: CampaignNodeStatus }) {
  return node?.status === "AVAILABLE" || node?.status === "FAILED";
}

// 节点状态与连线都来自阶段顺序。成功后连曾失败的同层备选也必须关闭。
export function applyProgress<Id extends string, Node extends { id: Id; layer: number }>(
  nodes: readonly Node[], progress: NetworkProgress<Id>,
) {
  const done = new Set(progress.completed);
  // 旧版存档可能缺少早期结算记录，以最后完成的阶段为准。
  const current = 1 + Math.max(-1, ...nodes.filter((node) => done.has(node.id)).map((node) => node.layer));
  return nodes.map((node) => {
    const status: CampaignNodeStatus = done.has(node.id) ? "COMPLETED"
      : node.layer < current ? "EXPIRED"
      : node.layer !== current ? "LOCKED"
      : progress.failed.includes(node.id) ? "FAILED" : "AVAILABLE";
    return { ...node, status };
  });
}

export function recordOutcome<Id extends string>(progress: NetworkProgress<Id>, id: Id, success: boolean) {
  const { completed, failed } = progress;
  if (completed.includes(id)) return { completed, failed };
  return success ? { completed: [...completed, id], failed: [] as Id[] }
    : { completed, failed: failed.includes(id) ? failed : [...failed, id] };
}

export function buildNetwork<Id extends string>(
  stages: Stages<Id>, progress: NetworkProgress<Id> = { completed: [], failed: [] },
) {
  const layers = progress.legacyStages ?? stages;
  const ids = layers.flat();
  if (!layers.length || layers.some((layer) => !layer.length) || new Set(ids).size !== ids.length) {
    throw new Error("任务阶段不能为空，节点编号必须唯一");
  }
  const nodes = layers.flatMap((items, layer) => items.map((id, index) => ({
    id, layer, index,
    position: {
      // 四阶段沿用 F-117 原有坐标，其他规模按阶段均分可用宽度。
      x: layers.length === 4 ? 120 + layer * 250 : (layer + 0.5) * 1000 / layers.length,
      y: items.length === 2 ? 190 + index * 220 : (index + 0.5) * 600 / items.length,
    },
  })));
  const edges = layers.flatMap((items, layer) =>
    items.flatMap((from) => (layers[layer + 1] ?? []).map((to) => ({ from, to }))));
  return { nodes: applyProgress(nodes, progress), edges };
}

// 旧机队存档允许任选任务。已完成的层按历史顺序保留，当前规划或在途任务排在余下层之前。
// 同层已完成多项时保留全部战果。已进入旧终局的玩家无需补做新增阶段。
export function restoreProgress<Id extends string>(
  stages: Stages<Id>, progress: NetworkProgress<Id>, active?: Id,
): NetworkProgress<Id> {
  const { completed, failed, legacyStages } = progress;
  if (Array.isArray(failed)) return { completed, failed, legacyStages };
  const remaining = [...stages];
  const history: (readonly Id[])[] = [];
  for (const id of completed) {
    const index = remaining.findIndex((items) => items.includes(id));
    if (index >= 0) history.push(...remaining.splice(index, 1));
  }
  if (active) {
    const index = remaining.findIndex((items) => items.includes(active));
    if (index >= 0) history.push(...remaining.splice(index, 1));
    else if (stages.flat().includes(active)) {
      // 旧版可以在同层另一任务成功后继续执行当前任务。
      const layer = history.findIndex((items) => items.includes(active));
      history[layer] = history[layer].filter((id) => id !== active);
      history.push([active]);
    }
  }
  const final = stages[stages.length - 1][0];
  if (!completed.includes(final) && active !== final) history.push(...remaining);
  const unchanged = history.length === stages.length && history.every((layer, i) => layer === stages[i]);
  return { completed, failed: [], legacyStages: unchanged ? undefined : history };
}
