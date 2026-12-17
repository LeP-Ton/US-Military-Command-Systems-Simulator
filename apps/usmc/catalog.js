/** @type {import("../catalog.js").Catalog} */
const catalog = {
  zh: "美国海军陆战队",
  en: "U.S. Marine Corps",
  systems: [
    {
      level: "L2", equipment: "f35b", legacy: "f35b",
      name: "F-35B",
      title: ["分布式前进基地", "Forward base network"],
      description: ["开放前进基地，预留跨基地回收位，并把有限的保障包送到下一轮出动地点。", "Open forward bases, reserve recovery elsewhere, and deliver limited service packs to where the next flight will depart."],
      theme: "bases",
    },
  ],
};

export default catalog;