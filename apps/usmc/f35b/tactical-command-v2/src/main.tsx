import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider, ViewportScaler } from "@usaf/tactical";
import { FleetChapter } from "@usaf/f35a-v2/chapter";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider carrier chapterTitle={["F-35B 战术指挥系统 2", "F-35B Tactical Command System II"]}>
      <ViewportScaler responsive>
        <FleetChapter carrier />
      </ViewportScaler>
    </I18nProvider>
  </StrictMode>,
);
