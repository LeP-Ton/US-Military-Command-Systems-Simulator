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
      description: ["逐机规划航线，指挥机群同时出动。返航后可调整航线，再次派遣。", "Plan individual routes and launch the flight together. Adjust routes between sorties."],
      theme: "fleet",
    },
  ],
};

export default catalog;
