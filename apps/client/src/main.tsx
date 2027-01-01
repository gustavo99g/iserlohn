import React from "react";
import ReactDOM from "react-dom/client";
// Fontes empacotadas no app: funcionam no Odin mesmo sem internet.
import "./fonts.css";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
