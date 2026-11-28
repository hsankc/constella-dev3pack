import { ClientProvider } from "@solana/react";
import {walletClient} from "./solana";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { UiPreferencesProvider } from "./uiPreferences";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ClientProvider client={walletClient}><UiPreferencesProvider>
      <App />
    </UiPreferencesProvider></ClientProvider>
  </React.StrictMode>
);
