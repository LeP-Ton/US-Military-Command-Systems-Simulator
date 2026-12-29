import { SeededRandom, type Caption } from "@usaf/sim-core";

function climate<const Id extends string>(id: Id, name: Caption, snowLine: number, perennialStreams = true) {
  return { id, name, snowLine, perennialStreams } as const;
}

export const temperate = climate("temperate", ["温带高山", "Alpine"], 36);
export const desert = climate("desert", ["中东沙漠", "Middle Eastern desert"], 44, false);

// 顺序属于地表版本的一部分。按行动代码抽取一次，两个篇章和所有节点共用。
export const regions = [
  climate("plains", ["温带平原", "Temperate plains"], 43),
  desert,
  climate("tundra", ["寒带冻原", "Tundra"], 20),
  climate("rainforest", ["热带雨林", "Rainforest"], 55),
  climate("arid", ["干旱山地", "Arid mountains"], 39, false),
  climate("mediterranean", ["地中海", "Mediterranean"], 36),
  climate("steppe", ["高原草原", "High steppe"], 38),
  temperate,
] as const;
export type Region = typeof regions[number];

export function regionFor(seed: string, version: "km-1" | "km-2" = "km-2"): Region {
  // 只剥离任务网络追加的节点和场次后缀，保留行动代码中的冒号。
  const code = seed.replace(/:C\d+-\d+(?:-M01)?$/, "");
  return version === "km-1"
    ? new SeededRandom(code + ":GEOGRAPHY:1").pick([temperate, desert])
    : new SeededRandom(code + ":GEOGRAPHY:2").pick(regions);
}
