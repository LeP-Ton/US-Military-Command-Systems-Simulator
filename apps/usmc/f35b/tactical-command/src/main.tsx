import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider, ViewportScaler } from "@usaf/tactical";
import { FleetChapter } from "@usaf/f35a/chapter";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider carrier chapterTitle={["F-35B 战术指挥系统", "F-35B Tactical Command System"]}>
      <ViewportScaler responsive>
        <FleetChapter carrier />
      </ViewportScaler>
    </I18nProvider>
  </StrictMode>,
);
