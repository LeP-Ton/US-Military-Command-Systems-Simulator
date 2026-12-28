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
    {
      level: "L2", equipment: "f117", generation: 2,
      name: "F-117",
      title: ["山地单机突防", "Ridge navigation"],
      description: ["在等高线图上辨认山脊，选中雷达研判遮蔽，规划打击与撤离航线。", "Trace the ridges, inspect radar shadows and plan a strike and extraction."],
      theme: "stealth",
    },
    {
      level: "L2", equipment: "f35a", generation: 2,
      name: "F-35A",
      title: ["河谷机群出动", "Valley sorties"],
      description: ["沿河谷规划多机航线，比较各机受遮蔽的航段，调度下一轮出动。", "Plan routes along the valley, compare radar shadows and coordinate repeat sorties."],
      theme: "fleet",
    },
    {
      level: "L2", equipment: "f117", generation: 3,
      name: "F-117",
      title: ["卫星图上的山地突防", "Mountain penetration"],
      description: ["在模拟卫星影像上辨认林线与山脊，切换等高线核对遮蔽，完成打击与撤离。", "Read the ridges in simulated satellite imagery. Check contours and radar shadows to plan your strike and extraction."],
      theme: "stealth",
    },
    {
      level: "L2", equipment: "f35a", generation: 3,
      name: "F-35A",
      title: ["卫星图上的河谷出动", "River valley operations"],
      description: ["沿模拟卫星图上的河道规划多机航线，利用两岸高地遮蔽，保留机队执行后续任务。", "Follow the river on a simulated satellite map. Use the valley walls for cover and preserve your fleet for later missions."],
      theme: "fleet",
    },
  ],
};

export default catalog;
