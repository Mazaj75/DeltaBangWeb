import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/special-elite";
import "@fontsource/crimson-text/latin-400-italic.css"; // the text on the cards
import "./styles.css";
import { App } from "./App";
import { startUpdateCheck } from "./update";

startUpdateCheck();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
