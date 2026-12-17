import React from "react";
import ReactDOM from "react-dom/client";
import "../options/index.css";
import { ConfigApp } from "../options/ConfigApp.tsx";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ConfigApp mode="popup" />
  </React.StrictMode>,
);
