import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./fonts";
import "./styles.css";
import { SharedProvider } from "./settings/shared";
import { AuthProvider } from "./settings/auth";
import { HaCommandsProvider } from "./settings/useHaCommands";
import { LiveProvider } from "./settings/live";
import { Stage } from "./shell/Stage";
import { Shell } from "./shell/Shell";
import { registerSW } from "virtual:pwa-register";

registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SharedProvider>
      <AuthProvider>
        <LiveProvider>
          <HaCommandsProvider>
            <Stage>
              <Shell />
            </Stage>
          </HaCommandsProvider>
        </LiveProvider>
      </AuthProvider>
    </SharedProvider>
  </StrictMode>,
);
