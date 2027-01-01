import { carrierGold, carrierIsland, carrierOutline, deckMarks } from "../packages/tactical/src/ui/carrierSymbol";
import type { AircraftModel } from "../packages/tactical/src/config/aircraftProfiles";
import nighthawk from "../packages/tactical/src/assets/f117-top-silhouette.png";
import { icon, jetShape } from "./symbols";
import { satelliteMap } from "@usaf/tactical-v3";
import { mapHeight, mapWidth, terrain } from "./terrain";

const revealDuration = 1.25;

type Translate = (zh: string, en: string) => string;
type Route = {
  path: string;
  gold?: boolean;
  flight?: { id: string; offset: number; duration: number; path?: string };
};

function direction(x: number, y: number, angle: number, gold = false) {
  return `<path class="direction" transform="translate(${x} ${y}) rotate(${angle})"
    d="M7 0 -6 -5 -3 0 -6 5Z" fill="${gold ? "#f4c257" : "#5ce0c0"}">
    <animate attributeName="opacity" values="0;0;1" keyTimes="0;.85;1" dur="${revealDuration}s" fill="freeze"/>
  </path>`;
}

function waypoint(x: number, y: number, name: string) {
  return `<g transform="translate(${x} ${y})" class="waypoint">
    <circle r="6" fill="#09201b" stroke="#5ce0c0" stroke-width="2.5"/>
    <text y="-17" fill="#5ce0c0">${name}</text></g>`;
}

function target(x: number, y: number, name: string) {
  return `<g transform="translate(${x} ${y})">
    <circle r="37" stroke="#ed8b65" stroke-width="1.5" fill="#e6844f13"/>
    <circle r="16" stroke="#ed8b65aa" fill="none" stroke-dasharray="3 4"/>
    <path d="M0-8 8 0 0 8 -8 0Z" fill="#f4c257"/>
    <text y="-50" fill="#f4c257">${name}</text></g>`;
}

function base(x: number, y: number, name: string, extraction = false) {
  const r = extraction ? 34 : 21;
  return `<g transform="translate(${x} ${y})" fill="#5ce0c0">
    <rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" fill-opacity=".1" stroke="#5ce0c0"/>
    ${extraction ? "" : '<rect x="-15" y="-15" width="30" height="30" fill-opacity=".1" stroke="#5ce0c0"/>'}
    <circle r="6"/><text y="${r + 24}">${name}</text></g>`;
}

function radar(x: number, y: number, radius: number, angle: number) {
  return `<g transform="translate(${x} ${y})" stroke="#dba74d9c">
    <circle r="${radius}" stroke-width="1.5" stroke-dasharray="8 7" fill="#e9a23408"/>
    <circle r="4" fill="#121b11"/><path d="M-8 0H8M0-8V8" stroke="#e5b35e"/>
    <g transform="scale(${radius / 100})" stroke="none">
      <g class="sweep">
        <animateTransform attributeName="transform" type="rotate" from="${angle}" to="${angle + 360}" dur="16s" repeatCount="indefinite"/>
        <path d="M0 0 80 -60 A100 100 0 0 1 100 0Z" fill="url(#sweep-light)"/>
        <path d="M0 0H100" stroke="#f7c15b88" stroke-width="1.4"/>
      </g>
    </g></g>`;
}

// 所有坐标都是玩法示意，不读取玩家当前的任务与路线。
function scenario(model: AircraftModel, t: Translate) {
  const routes: Route[] = [];
  if (model === "F-117") {
    const ingress = "M116 428 L284 311 Q298 301 313 308 L434 368 Q449 375 460 362 L604 191";
    const exit = "L740 232 Q758 237 767 220 L830 100";
    routes.push(
      { path: ingress, flight: { id: "", offset: .015, duration: 36, path: ingress + exit } },
      { path: "M604 191" + exit, gold: true },
    );
    return {
      routes, legend: [t("出动", "Ingress"), t("撤离", "Exit")],
      radars: radar(438, 221, 111, 178) + radar(735, 365, 89, 290),
      markers: waypoint(116, 428, "INS") + waypoint(298, 305, "WP 01") + waypoint(448, 370, "WP 02")
        + direction(222, 354, -35) + direction(377, 340, 26) + direction(528, 281, -50)
        + direction(686, 215, 17, true) + direction(796, 165, -62, true)
        + target(604, 191, t("打击目标", "Objective")) + base(830, 100, t("撤离区", "Exit zone"), true),
    };
  }
  if (model === "F-35A") {
    routes.push(
      { path: "M124 384 L330 198 Q341 188 356 185 L700 119", flight: { id: "01", offset: .30, duration: 29 } },
      { path: "M124 384 L389 310 Q406 305 420 296 L700 119", flight: { id: "02", offset: .35, duration: 28 } },
      { path: "M124 384 L460 383 Q480 383 499 378 L776 302", flight: { id: "03", offset: .42, duration: 30 } },
      { path: "M124 384 L414 458 Q432 463 449 455 L776 302", flight: { id: "04", offset: .27, duration: 31 } },
    );
    return {
      routes, legend: [t("出动", "Sortie")],
      radars: radar(472, 255, 112, 55),
      markers: base(124, 384, t("回收基地", "Home base")) + target(700, 119, t("目标 01", "Target 01"))
        + target(776, 302, t("目标 02", "Target 02")),
    };
  }
  routes.push(
    { path: "M145 280 L370 160 L665 134", flight: { id: "01", offset: .38, duration: 18 } },
    { path: "M145 280 L395 367 L725 404", flight: { id: "02", offset: .45, duration: 19 } },
    { path: "M665 134 L465 229 L145 280", gold: true, flight: { id: "03", offset: .37, duration: 17 } },
    { path: "M725 404 L467 305 L145 280", gold: true, flight: { id: "04", offset: .35, duration: 18 } },
  );
  return {
    routes, legend: [t("出动", "Launch"), t("返舰", "Recovery")],
    radars: radar(710, 227, 111, 195) + radar(605, 363, 89, 120),
    markers: `<g transform="translate(145 280)">
      <g transform="scale(1.3)">
        <path d="${carrierOutline}" fill="${carrierGold}" stroke="#07100e" stroke-width="2" paint-order="stroke"/>
        <path d="${carrierIsland}" fill="#513b16"/>
        <path d="${deckMarks}" fill="none" stroke="#93601e"/>
      </g>
      <text y="49" fill="${carrierGold}">${t("两栖攻击舰", "Assault ship")}</text></g>`
      + target(665, 134, t("目标 01", "Target 01")) + target(725, 404, t("目标 02", "Target 02")),
  };
}

function routeLine(route: Route, index: number) {
  // 以实线遮罩逐步显露虚线，保留出动、撤离两段的独立颜色。
  return `<mask id="route-${index}" maskUnits="userSpaceOnUse" x="0" y="0" width="${mapWidth}" height="${mapHeight}">
    <path d="${route.path}" pathLength="1" fill="none" stroke="white" stroke-width="10" stroke-dasharray="1">
      <animate attributeName="stroke-dashoffset" values="1;0" dur="${revealDuration}s" fill="freeze"/>
    </path>
  </mask>
  <g mask="url(#route-${index})" fill="none">
    <path d="${route.path}" stroke="#071613ae" stroke-width="5"/>
    <path d="${route.path}" stroke="${route.gold ? "#f4c257" : "#5ce0c0"}" stroke-width="2.2" stroke-dasharray="8 5"/>
  </g>`;
}

function aircraft(model: AircraftModel, route: Route) {
  const flight = route.flight;
  if (!flight) return "";
  const { duration, offset, id } = flight;
  const shape = model === "F-117"
    ? `<image href="${nighthawk}" x="-15" y="-22.5" width="30" height="45"/>`
    : `<g transform="scale(.78)" fill="#f4c257">${jetShape(model === "F-35B")}</g>`;
  // 机身跟随切线转向，机号使用同一条路径但始终正向可读。首尾淡出，避免瞬移。
  const timing = `dur="${duration}s" begin="-${duration * offset}s" repeatCount="indefinite"`;
  const path = flight.path ?? route.path;
  return `<g class="flight">
    <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.035;.965;1" ${timing}/>
    <g class="airframe">
      <animateMotion path="${path}" rotate="auto" ${timing}/>
      <g transform="rotate(90)">${shape}</g>
    </g>
    ${id ? `<g class="callsign"><animateMotion path="${path}" ${timing}/><text y="33" fill="#f4c257">${id}</text></g>` : ""}
  </g>`;
}

const motion = matchMedia("(prefers-reduced-motion: reduce)");
let paused = motion.matches;

export function showPreview(container: HTMLElement, model: AircraftModel, t: Translate, satellite = false) {
  const { routes, markers, radars, legend } = scenario(model, t);
  const valley = model === "F-35A";
  const background = satellite ? satelliteMap(valley ? "DUNE" : "ATLAS", valley, model === "F-35B") : terrain(model);
  container.innerHTML = `
    <div class="chart" aria-hidden="true">
      <svg viewBox="0 0 ${mapWidth} ${mapHeight}" class="overlay">
        <defs>
          <linearGradient id="sweep-light" x1="0" y1="0" x2="0" y2="1">
            <stop stop-color="#f4c257" stop-opacity="0"/><stop offset="1" stop-color="#f4c257" stop-opacity=".16"/>
          </linearGradient>
        </defs>
        ${radars}
        ${routes.map(routeLine).join("")}
        ${markers}
        <g>
          <animate attributeName="opacity" values="0;0;1" keyTimes="0;.68;1" dur="1s" fill="freeze"/>
          ${routes.map(route => aircraft(model, route)).join("")}
        </g>
      </svg>
    </div>
    <div class="map-key">
      ${legend.map(name => `<span>${name}</span>`).join("")}
      <span>${t("玩法示意", "Preview")}</span>
      <button class="motion"></button>
    </div>`;
  container.querySelector(".chart")!.prepend(background);
  const svg = container.querySelector("svg")!;
  const button = container.querySelector("button")!;
  function updateMotion() {
    if (paused || document.hidden) {
      svg.pauseAnimations();
      // 直接展示完整路径，避免减少动态效果模式或手动暂停时只看见半条线。
      if (paused && svg.getCurrentTime() < revealDuration) svg.setCurrentTime(revealDuration);
    } else {
      svg.unpauseAnimations();
    }
    button.innerHTML = icon(paused ? "play" : "pause");
    button.title = paused ? t("播放地图演示", "Play map preview") : t("暂停地图演示", "Pause map preview");
    button.setAttribute("aria-label", button.title);
  }
  function onPreferenceChange() {
    paused = motion.matches;
    updateMotion();
  }
  button.onclick = () => {
    paused = !paused;
    updateMotion();
  };
  updateMotion();
  motion.addEventListener("change", onPreferenceChange);
  document.addEventListener("visibilitychange", updateMotion);
  return () => {
    motion.removeEventListener("change", onPreferenceChange);
    document.removeEventListener("visibilitychange", updateMotion);
  };
}
