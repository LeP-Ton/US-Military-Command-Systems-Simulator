import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider, ViewportScaler } from "@usaf/tactical";
import { F35AChapter } from "./Chapter";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider chapterTitle={["F-35A 战术指挥系统 2", "F-35A Tactical Command System II"]}>
      <ViewportScaler responsive>
        <F35AChapter />
      </ViewportScaler>
    </I18nProvider>
  </StrictMode>,
);
