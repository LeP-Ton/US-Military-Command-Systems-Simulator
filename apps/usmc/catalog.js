/** @type {import("../catalog.js").Catalog} */
const catalog = {
  zh: "美国海军陆战队",
  en: "U.S. Marine Corps",
  systems: [
    {
      level: "L2", equipment: "f35b", legacy: "f35b",
      name: "F-35B",
      title: ["舰载机群出动", "Shipborne sorties"],
      description: ["从两栖攻击舰起飞，在经典滨海战场指挥机群，多轮出动后追踪移动甲板返舰。", "Command repeated sorties on the classic coastal map. Return to the moving amphibious assault ship."],
      theme: "coast",
    },
    {
      level: "L2", equipment: "f35b", generation: 2,
      name: "F-35B",
      title: ["滨海等高线行动", "Coastal contours"],
      description: ["在滨海等高线图上研判地形遮蔽，安排多机从移动甲板起飞和返舰。", "Read the coastal contours and radar shadows. Coordinate launches and landings on a moving deck."],
      theme: "coast",
    },
    {
      level: "L2", equipment: "f35b", generation: 3,
      name: "F-35B",
      title: ["滨海舰载行动", "Littoral carrier operations"],
      description: ["从移动的两栖攻击舰起飞，规划沿岸航线，指挥机群返舰。", "Launch from a moving amphibious assault ship, plot coastal routes and recover aboard."],
      theme: "coast",
    },
  ],
};

export default catalog;