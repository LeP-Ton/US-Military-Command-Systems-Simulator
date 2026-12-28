import { EditionContext } from "@usaf/tactical-v2/edition";
import { satelliteLayer } from "@usaf/tactical-v3";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider, ViewportScaler } from "@usaf/tactical";
import { F35AChapter } from "@usaf/f35a-v2/chapter";
import "@usaf/tactical-v3/styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider chapterTitle={["F-35A 战术指挥系统 3", "F-35A Tactical Command System III"]}>
      <ViewportScaler responsive>
        <EditionContext.Provider value={{ generation: 3, satellite: satelliteLayer }}>
          <F35AChapter />
        </EditionContext.Provider>
      </ViewportScaler>
    </I18nProvider>
  </StrictMode>,
);
