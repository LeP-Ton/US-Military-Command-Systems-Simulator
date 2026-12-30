import React from "react";
import ReactDOM from "react-dom/client";
import { I18nProvider, F117App, ViewportScaler } from "@usaf/tactical-v2/f117";
import "@usaf/tactical/styles.css";
import "@usaf/tactical-v2/styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <I18nProvider chapterTitle={["F-117 战术指挥系统 2", "F-117 Tactical Command System II"]}>
      <ViewportScaler responsive>
        <F117App />
      </ViewportScaler>
    </I18nProvider>
  </React.StrictMode>,
);
