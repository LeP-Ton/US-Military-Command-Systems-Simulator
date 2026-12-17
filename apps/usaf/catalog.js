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
      description: ["配置出动数量，分配多个目标。飞机返航整备后可自动执行下一轮指令。", "Assign aircraft across several objectives and set their orders for the next sortie after recovery."],
      theme: "fleet",
    },
  ],
};

export default catalog;