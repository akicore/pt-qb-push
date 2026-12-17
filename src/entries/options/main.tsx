import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { ConfigApp } from "./ConfigApp.tsx";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ConfigApp mode="options" />
  </React.StrictMode>,
);
