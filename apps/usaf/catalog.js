/** @type {import("../catalog.js").Catalog} */
const catalog = {
  zh: "美国空军",
  en: "U.S. Air Force",
  systems: [
    {
      level: "L2", equipment: "f117", legacy: "f117",
      name: "F-117",
      title: ["单机航线指挥", "Single-aircraft routing"],
      description: ["在有限情报下规划一架飞机的航线，完成任务并抵达撤离区。", "Plot one aircraft’s route with incomplete intelligence, complete the objective, and reach extraction."],
      theme: "stealth",
    },
    {
      level: "L2", equipment: "f35a", legacy: "f35a",
      name: "F-35A",
      title: ["多轮机群出动", "Multi-sortie command"],
      description: ["逐机绘制航线，确认后有航线的飞机同时出动，沿途攻击首个有效目标。返航后可沿用或修改航线，再手动派遣。", "Plot routes and launch all aircraft with waypoints. Each attacks the first active objective it encounters. Reuse or edit the route before relaunching."],
      theme: "fleet",
    },
  ],
};

export default catalog;
