import { EditionContext } from "@usaf/tactical-v2/edition";
import { satelliteLayer } from "@usaf/tactical-v3";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider, ViewportScaler } from "@usaf/tactical";
import { FleetChapter } from "@usaf/f35a-v2/chapter";
import "@usaf/tactical-v3/styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider carrier chapterTitle={["F-35B 战术指挥系统 3", "F-35B Tactical Command System III"]}>
      <ViewportScaler responsive>
        <EditionContext.Provider value={{ generation: 3, satellite: satelliteLayer }}>
          <FleetChapter carrier />
        </EditionContext.Provider>
      </ViewportScaler>
    </I18nProvider>
  </StrictMode>,
);
