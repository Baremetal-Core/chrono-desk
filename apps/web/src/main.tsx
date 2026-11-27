import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./fonts";
import "./styles.css";
import { SharedProvider } from "./settings/shared";
import { Stage } from "./shell/Stage";
import { Shell } from "./shell/Shell";
import { registerSW } from "virtual:pwa-register";

registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SharedProvider>
      <Stage>
        <Shell />
      </Stage>
    </SharedProvider>
  </StrictMode>,
);
