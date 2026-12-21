/** @type {import("../catalog.js").Catalog} */
const catalog = {
  zh: "美国海军陆战队",
  en: "U.S. Marine Corps",
  systems: [
    {
      level: "L2", equipment: "f35b", legacy: "f35b",
      name: "F-35B",
      title: ["分布式前进基地", "Forward base network"],
      description: ["启用前进基地，调拨补给，为机群安排跨基地回收。", "Open bases, move supplies and arrange cross-base recovery."],
      theme: "bases",
    },
  ],
};

export default catalog;