import { groups, levels } from "../apps/catalog.js";
import { aircraftProfiles, type AircraftModel } from "../packages/tactical/src/config/aircraftProfiles";
import { icon, planform } from "./symbols";
import insignia from "./art/shield.svg";
import { showPreview } from "./preview";
import "./style.css";

type Language = "zh" | "en";
const key = "f117-tactical-command-system:language:v1";

function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(key);
    return saved === "en" || (saved === null && localStorage.getItem("usaf-terminal:language") === '"en"') ? "en" : "zh";
  } catch {
    return "zh";
  }
}

const profiles: Record<string, {
  model: AircraftModel;
  alias: [string, string];
  aircraft: number;
  stages: number;
}> = {
  f117: { model: "F-117", alias: ["夜鹰", "Nighthawk"], aircraft: 1, stages: 4 },
  f35a: { model: "F-35A", alias: ["闪电 II", "Lightning II"], aircraft: 4, stages: 4 },
  f35b: { model: "F-35B", alias: ["闪电 II", "Lightning II"], aircraft: 4, stages: 5 },
};

function byGeneration(generation: number) {
  return groups.map(group => ({ ...group, systems: group.systems.filter(app => (app.generation ?? 1) === generation) }))
    .filter(group => group.systems.length > 0);
}
let services = byGeneration(1);
let systems = services.flatMap(group => group.systems);
const root = document.getElementById("root")!;
let language = initialLanguage();
let disposePreview: (() => void) | undefined;
const t = (zh: string, en: string) => language === "zh" ? zh : en;
const pad = (value: number) => String(value).padStart(2, "0");
const href = (app: typeof systems[number]) => `./${import.meta.env.DEV ? app.source : app.route}/`;

// 链接保留所选篇章，浏览器返回主页后仍能看到刚才的系统。
function selectedIndex() {
  const index = systems.findIndex(app => app.route === location.hash.slice(1));
  return index < 0 ? 0 : index;
}

function render() {
  const generation = Number(/^#v([23])\//.exec(location.hash)?.[1] ?? 1);
  services = byGeneration(generation);
  systems = services.flatMap(group => group.systems);
  const title = generation === 3 ? t("美国军事指挥系统模拟器 3", "U.S. Military Command Systems Simulator III")
    : generation === 2 ? t("美国军事指挥系统模拟器 2", "U.S. Military Command Systems Simulator II")
    : t("美国军事指挥系统模拟器", "U.S. Military Command Systems Simulator");
  document.title = title;
  document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  root.innerHTML = `
    <header class="topbar"><div class="rail">
      <div class="brand">
        <img class="insignia" src="${insignia}" width="42" height="47"
          alt="${t("四星条纹盾牌", "Four-star striped shield")}">
        <div><h1>${title}</h1><p lang="en">${t("U.S. Military Command Systems Simulator", "Tactical command systems")}</p></div>
      </div>
      <div class="tools">
        <div class="clock">${icon("clock")} <time></time><span>UTC</span></div>
        <div class="languages" role="group" aria-label="${t("语言", "Language")}">
          <button data-language="zh" lang="zh-CN" aria-pressed="${language === "zh"}">中文</button>
          <button data-language="en" lang="en" aria-pressed="${language === "en"}">EN</button>
        </div>
        <span role="status" class="notice"></span>
        ${document.fullscreenEnabled ? '<button class="fullscreen"></button>' : ""}
      </div>
    </div></header>
    <main class="rail workspace">
      <nav class="directory" aria-labelledby="catalog">
        <h2 id="catalog">${icon("list")}${t("系统选择", "System select")}<span class="counter"></span></h2>
        <div class="editions" role="group" aria-label="${t("系统代际", "Generation")}">
          <button data-edition="1" aria-pressed="${generation === 1}">${t("第一代 · 经典", "I · Classic")}</button>
          <button data-edition="2" aria-pressed="${generation === 2}">${t("第二代 · 等高线", "II · Contours")}</button>
          <button data-edition="3" aria-pressed="${generation === 3}">${t("第三代 · 卫星", "III · Satellite")}</button>
        </div>
        <div class="services" style="--count: ${systems.length}">
          ${services.map(group => `
            <section class="service">
              <h3>${icon(group.scope === "usaf" ? "air" : group.scope === "usmc" ? "marine" : "stages")}
                ${group[language]}<span>${group.scope.toUpperCase()}</span></h3>
              ${group.systems.map(app => `
                <button class="station" data-index="${systems.indexOf(app)}" aria-controls="preview">
                  ${planform(app.equipment)}
                  <span><strong>${app.name}</strong><small>${t(...app.title)}</small></span>
                  ${icon("right")}
                </button>`).join("")}
            </section>`).join("")}
        </div>
      </nav>
      <section id="preview" aria-label="${t("系统预览", "System preview")}">
        <div class="scene">
          <div class="brief" aria-live="polite" aria-atomic="true"></div>
          <div class="map"></div>
          <div class="frame" aria-hidden="true"></div>
        </div>
        <div class="launch-bar">
          <dl></dl>
          <a class="launch">${t("进入系统", "Enter system")}${icon("launch")}</a>
        </div>
      </section>
    </main>
    <footer><div class="rail">
      <span class="ready"><i></i>${t("系统就绪", "Systems ready")}</span>
      <span class="save">${icon("save")}${t("进度自动保存至本机", "Progress saves on this device")}</span>
      <span class="shortcuts"><kbd>↑</kbd><kbd>↓</kbd> ${t("切换系统", "Select system")}
        <kbd>Enter</kbd> ${t("进入系统", "Enter system")}</span>
    </div></footer>`;
  updateClock();
  updateFullscreen();
  select(selectedIndex());
}

function select(index: number) {
  const app = systems[index];
  const group = services.find(item => item.systems.includes(app))!;
  const profile = profiles[app.equipment ?? ""];
  root.querySelectorAll<HTMLElement>("[data-index]").forEach(button => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.index) === index));
  });
  disposePreview?.();
  const map = root.querySelector<HTMLElement>(".map")!;
  map.hidden = !profile;
  disposePreview = profile ? showPreview(map, profile.model, t, app.generation === 3) : undefined;
  root.querySelector(".counter")!.innerHTML = `<b>${pad(index + 1)}</b> / ${pad(systems.length)}`;
  root.querySelector(".brief")!.innerHTML = `
    <div class="eyebrow">${group[language]} <span>//</span> ${app.level} ${t(...levels[app.level])}</div>
    <h2>${app.name}${profile ? `<span>${t(...profile.alias)}</span>` : ""}</h2>
    <p>${t(...app.description)}</p>`;
  const stats = root.querySelector("dl")!;
  stats.innerHTML = profile ? `
    <div><dt>${icon("unit")}${t("飞机数量", "Aircraft")}</dt><dd>${pad(profile.aircraft)}</dd></div>
    <div><dt>${icon("range")}${t("满油航程", "Range")}</dt><dd>${aircraftProfiles[profile.model].maxRange} <small>u</small></dd></div>
    <div><dt>${icon("stages")}${t("战役阶段", "Stages")}</dt><dd>${pad(profile.stages)}</dd></div>
  ` : `<div><dt>${group.scope.toUpperCase()}</dt><dd>${group[language]}</dd></div>`;
  const launch = root.querySelector<HTMLAnchorElement>(".launch")!;
  launch.href = href(app);
  launch.setAttribute("aria-label", t(`进入 ${app.name} 系统`, `Enter ${app.name} system`));
}

function switchTo(index: number) {
  const next = (index + systems.length) % systems.length;
  history.replaceState(null, "", "#" + systems[next].route);
  select(next);
}

function updateClock() {
  root.querySelector("time")!.textContent = new Date().toISOString().slice(11, 19);
}

function updateFullscreen() {
  const button = root.querySelector<HTMLButtonElement>(".fullscreen");
  if (!button) return;
  const active = Boolean(document.fullscreenElement);
  button.innerHTML = icon(active ? "collapse" : "expand");
  button.title = active ? t("退出全屏", "Exit fullscreen") : t("全屏显示", "Fullscreen");
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-pressed", String(active));
}

root.addEventListener("click", async event => {
  const button = (event.target as Element).closest("button");
  if (!button) return;
  const { language: lang, index } = button.dataset;
  if (button.dataset.edition) {
    const options = byGeneration(Number(button.dataset.edition)).flatMap(group => group.systems);
    const current = systems[selectedIndex()];
    const selected = options.find(app => app.equipment === current.equipment) ?? options[0];
    history.replaceState(null, "", "#" + selected.route);
    render();
    root.querySelector<HTMLButtonElement>('.editions [aria-pressed="true"]')?.focus({ preventScroll: true });
  } else if (lang) {
    language = lang === "en" ? "en" : "zh";
    try {
      localStorage.setItem(key, language);
    } catch {
      // 存储不可用时仍可在主页内切换语言。
    }
    render();
    root.querySelector<HTMLButtonElement>(`[data-language="${language}"]`)?.focus();
  } else if (index !== undefined) {
    switchTo(Number(index));
  } else if (button.classList.contains("fullscreen")) {
    const notice = root.querySelector<HTMLElement>(".notice")!;
    notice.textContent = "";
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      notice.textContent = t("浏览器未允许切换全屏", "Fullscreen unavailable in this browser");
      window.setTimeout(() => { notice.textContent = ""; }, 3500);
      updateFullscreen();
    }
  }
});

document.addEventListener("keydown", event => {
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const focus = document.activeElement;
  if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(event.key)) {
    event.preventDefault();
    const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
    switchTo(selectedIndex() + (forward ? 1 : -1));
    root.querySelector<HTMLButtonElement>('.station[aria-pressed="true"]')?.focus({ preventScroll: true });
  } else if (event.key === "Enter" && (focus === document.body || focus?.matches('.station[aria-pressed="true"]'))) {
    event.preventDefault();
    root.querySelector<HTMLAnchorElement>(".launch")!.click();
  }
});
document.addEventListener("fullscreenchange", updateFullscreen);
window.addEventListener("hashchange", render);
// 浏览器从往返缓存中恢复页面时，同步玩家在子系统里修改的语言。
window.addEventListener("pageshow", event => {
  if (!event.persisted) return;
  language = initialLanguage();
  render();
});
render();
window.setInterval(updateClock, 1000);
