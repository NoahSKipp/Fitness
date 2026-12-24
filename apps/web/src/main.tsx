import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/figtree/index.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/jetbrains-mono/500.css";
import "./index.css";
import { App } from "./App";
import { initAppearance } from "./lib/appearance";
import { isNativeIos } from "./lib/platform";

initAppearance();
if (isNativeIos()) {
  document.documentElement.classList.add("ios-app");
  // Otherwise iOS zooms into every field that is tapped
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute("content", "width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
