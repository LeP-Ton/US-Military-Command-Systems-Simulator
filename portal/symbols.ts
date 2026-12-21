// 顶栏翼徽与功能图标均采用当前主题色。
export const insignia = `<svg class="insignia" viewBox="0 0 100 60" fill="currentColor" aria-hidden="true">
  <path d="M1 10H32L35 17H8ZM11 21H34L37 28H18ZM21 32H36L39 39H28Z
    M99 10H68L65 17H92ZM89 21H66L63 28H82ZM79 32H64L61 39H72Z"/>
  <path d="M50 3 55 17 70 17 58 26 62 41 50 32 38 41 42 26 30 17 45 17Z" stroke="#06100d" stroke-width="2"/>
  <path d="M34 43 50 37 66 43 50 56Z" fill-rule="evenodd"/>
  <path d="M38 44 50 40 62 44 50 47Z" fill="#06100d"/>
</svg>`;

const symbols = {
  expand: "M8 4H4V8 M16 4H20V8 M20 16V20H16 M8 20H4V16",
  collapse: "M4 8H8V4 M16 4V8H20 M20 16H16V20 M8 20V16H4",
  clock: "M21 12A9 9 0 1 1 3 12 9 9 0 1 1 21 12 M12 6V12L16 14",
  list: "M3 4H10V11H3Z M14 4H21V11H14Z M3 15H10V21H3Z M14 15H21V21H14Z",
  left: "M15 5 8 12 15 19",
  right: "M9 5 16 12 9 19",
  launch: "M3 12H20 M13 5L20 12 13 19",
  unit: "M12 2 16 11 12 9 8 11Z M6 12 10 21 6 19 2 21Z M18 12 22 21 18 19 14 21Z",
  range: "M6 12a6 6 0 1 0 6-6 M12 2a10 10 0 1 0 10 10 M12 12 21 3 M15 3H21V9",
  stages: "M2 7 12 2 22 7 12 12Z M2 12 12 17 22 12 M2 17 12 22 22 17",
  save: "M4 3H17L21 7V21H4Z M8 3V10H16V3 M8 21V14H17V21",
  air: "M1 5 10 11 12 16 14 11 23 5 M2 10 9 14 M22 10 15 14 M6 16 12 20 18 16",
  marine: "M12 8a3 3 0 1 0 0-6 3 3 0 1 0 0 6V21 M7 10H17 M3 14Q4 20 12 21Q20 20 21 14 M2 17 3 13 6 15 M18 15 21 13 22 17",
};
export function icon(name: keyof typeof symbols) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="${symbols[name]}"/></svg>`;
}

export function planform(equipment?: string) {
  if (equipment === "f117") return '<span class="planform f117-planform" aria-hidden="true"></span>';
  if (equipment !== "f35a" && equipment !== "f35b") return icon("stages");
  return `<svg class="planform" viewBox="-26 -26 52 52" fill="currentColor" aria-hidden="true">
    <path d="M0 -24Q3 -21 3.7 -13L6 -10 6 -6 17 3 17 6.5 6 8.5 6 10 11.5 16 11.5 20
      5 18 3.5 21 3 23 -3 23 -3.5 21 -5 18 -11.5 20 -11.5 16 -6 10 -6 8.5 -17 6.5 -17 3
      -6 -6 -6 -10 -3.7 -13Q-3 -21 0 -24Z"/>
    <g fill="#07110e"><path d="M0 -18Q3 -14 1.6 -9L0 -8 -1.6 -9Q-3 -14 0 -18Z" opacity=".8"/>
      <path d="M3 7 9 15 8 18 4 14Z M-3 7 -9 15 -8 18 -4 14Z M-3 19H3V22H-3Z" opacity=".42"/>
      ${equipment === "f35b" ? '<path d="M-3 -6H3L3 0 0 2 -3 0Z" opacity=".52"/>' : ""}
    </g>
  </svg>`;
}
