import { EditionContext } from "@usaf/tactical-v2/edition";
import { AssistedWorkspace } from "@usaf/tactical-v3/advisor";
import { satelliteLayer } from "@usaf/tactical-v3";
import React from "react";
import ReactDOM from "react-dom/client";
import { I18nProvider, F117App, ViewportScaler } from "@usaf/tactical-v2/f117";
import "@usaf/tactical/styles.css";
import "@usaf/tactical-v2/styles.css";
import "@usaf/tactical-v3/styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <I18nProvider chapterTitle={["F-117 战术指挥系统 3", "F-117 Tactical Command System III"]}>
      <ViewportScaler responsive>
        <EditionContext.Provider value={{ generation: 3, satellite: satelliteLayer }}>
          <F117App Workspace={AssistedWorkspace} />
        </EditionContext.Provider>
      </ViewportScaler>
    </I18nProvider>
  </React.StrictMode>,
);
