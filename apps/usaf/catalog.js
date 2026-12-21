/** @type {import("../catalog.js").Catalog} */
const catalog = {
  zh: "美国空军",
  en: "U.S. Air Force",
  systems: [
    {
      level: "L2", equipment: "f117", legacy: "f117",
      name: "F-117",
      title: ["单机航线指挥", "Single-aircraft routing"],
      description: ["在有限情报下规划单机航线，完成打击后飞往撤离区。", "Plan a solo route with limited intel. Strike the target and reach extraction."],
      theme: "stealth",
    },
    {
      level: "L2", equipment: "f35a", legacy: "f35a",
      name: "F-35A",
      title: ["多轮机群出动", "Multi-sortie command"],
      description: ["为四架飞机分别规划航线，返航后调整航线，组织下一轮出动。", "Plan four flight paths. Adjust routes between sorties."],
      theme: "fleet",
    },
  ],
};

export default catalog;
