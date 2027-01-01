import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider, ViewportScaler } from "@usaf/tactical";
import { FleetChapter } from "./Chapter";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider chapterTitle={["F-35A 战术指挥系统", "F-35A Tactical Command System"]}>
      <ViewportScaler responsive>
        <FleetChapter />
      </ViewportScaler>
    </I18nProvider>
  </StrictMode>,
);
