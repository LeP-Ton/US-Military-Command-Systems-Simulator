import { groups, levels } from "../apps/catalog.js";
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

let language = initialLanguage();
const root = document.getElementById("root")!;
const availableGroups = groups.filter(group => group.systems.length > 0);

function render() {
  const t = (zh: string, en: string) => language === "zh" ? zh : en;
  const title = t("美国军事指挥系统模拟器", "U.S. Military Command Systems Simulator");
  document.title = title;
  document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  root.innerHTML = `
    <main class="portal">
      <header class="site-header">
        <span class="platform">${t("战术指挥系统", "TACTICAL COMMAND SYSTEMS")}</span>
        <div class="languages" aria-label="Language / 语言">
          <button type="button" data-language="zh" aria-pressed="${language === "zh"}">简体中文</button>
          <button type="button" data-language="en" aria-pressed="${language === "en"}">English</button>
        </div>
      </header>
      <section class="intro">
        <div class="intro-copy">
          <h1>${title}</h1>
          <p>${t("选择军种下的指挥席位。", "Choose a command station by service.")}</p>
        </div>
        <div class="hero-plot" aria-hidden="true">
          <div class="plot-ring one"></div><div class="plot-ring two"></div><div class="plot-ring three"></div>
          <div class="plot-cross"></div><span class="plot-signal"></span>
        </div>
      </section>
      <div class="services">
        ${availableGroups.map(group => `
          <section class="service" style="--count:${Math.min(group.systems.length, 3)}" aria-labelledby="${group.scope}">
            <h2 id="${group.scope}"><span>${group.scope.toUpperCase()}</span> ${group[language]}</h2>
            <div class="chapters">
              ${group.systems.map(app => `
                <a class="chapter ${app.theme}" href="./${import.meta.env.DEV ? app.source : app.route}/">
                  <span class="unit">${app.level} · ${t(...levels[app.level])}</span>
                  <span class="aircraft">${app.name}</span>
                  <span class="chapter-title">${t(...app.title)}</span>
                  <p>${t(...app.description)}</p>
                  <span class="enter"><span>${t("进入篇章", "Enter campaign")}</span><span aria-hidden="true">↗</span></span>
                </a>`).join("")}
            </div>
          </section>`).join("")}
      </div>
    </main>
  `;
}

root.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-language]");
  if (!button) return;
  language = button.dataset.language === "en" ? "en" : "zh";
  try {
    localStorage.setItem(key, language);
  } catch {
    // 单次会话仍可切换语言。
  }
  render();
  root.querySelector<HTMLButtonElement>('[data-language="' + language + '"]')?.focus();
});

render();
