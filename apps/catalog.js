import usaf from "./usaf/catalog.js";
import usmc from "./usmc/catalog.js";
import usa from "./usa/catalog.js";
import usn from "./usn/catalog.js";
import ussf from "./ussf/catalog.js";
import uscg from "./uscg/catalog.js";
import joint from "./joint/catalog.js";

export const services = { usaf, usmc, usa, usn, ussf, uscg };
/** @type {Record<"L4" | "L3" | "L2" | "L1", [string, string]>} */
export const levels = {
  L4: ["联合指挥", "Joint command"],
  L3: ["军种指挥", "Service command"],
  L2: ["部队指挥", "Unit command"],
  L1: ["平台操作", "Platform operation"],
};

/**
 * 装备目录聚合独立应用。L1 和 L2 并列，网页路径保留 L2 的装备短名。
 * @param {string} scope
 * @param {{ level: string, equipment?: string, generation?: 1 | 2 | 3, terminal?: string }} system
 */
export function systemPaths(scope, { level, equipment, terminal, generation = 1 }) {
  const validName = (/** @type {string | undefined} */ value) => value && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
  const isJoint = scope === "joint";
  if (isJoint !== (level === "L4") || (!isJoint && !Object.hasOwn(services, scope))) {
    throw new Error("指挥层级与归属不符：" + scope + "/" + level);
  }
  if (level === "L4" || level === "L3") {
    return { source: "apps/" + scope + "/command", route: scope + "/command" };
  }
  if (!validName(equipment) || equipment === "command") throw new Error("缺少有效装备目录");
  const series = scope + "/" + equipment;
  if (level === "L2" && generation > 1) return { source: "apps/" + series + "/tactical-command-v" + generation, route: "v" + generation + "/" + series };
  if (level === "L2") return { source: "apps/" + series + "/tactical-command", route: series };
  if (level === "L1" && validName(terminal) && terminal !== "tactical-command" && terminal !== "assets") {
    return { source: "apps/" + series + "/" + terminal, route: series + "/" + terminal };
  }
  throw new Error("无效的层级或终端目录：" + series);
}

/** @typedef {{level: keyof typeof levels, equipment?: string, generation?: 1 | 2 | 3, terminal?: string, legacy?: string, name: string, title: [string, string], description: [string, string], theme: string}} System */
/** @typedef {{zh: string, en: string, systems: System[]}} Catalog */
/** @type {Record<string, Catalog>} */
const catalogs = { ...services, joint };

export const groups = Object.entries(catalogs).map(([scope, catalog]) => ({
  scope, zh: catalog.zh, en: catalog.en,
  systems: catalog.systems.map(system => ({ ...system, ...systemPaths(scope, system) })),
}));
export const applications = groups.flatMap(group => group.systems);
