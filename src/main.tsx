import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { UiPreferencesProvider } from "./uiPreferences";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <UiPreferencesProvider>
      <App />
    </UiPreferencesProvider>
  </React.StrictMode>
);
