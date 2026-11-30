import { Maximize, Minimize } from "lucide-react";
import { useT } from "../i18n";
import { toggleFullscreen, useIsFullscreen } from "./fullscreen";

/** Enter or leave full screen; hidden where the browser has no full-screen support. */
export function FullscreenButton({ className, size }: { className?: string; size: number }) {
  const t = useT();
  const on = useIsFullscreen();
  if (typeof document === "undefined" || !document.fullscreenEnabled) return null;
  const label = on ? t("exitFullscreen") : t("enterFullscreen");
  return (
    <button className={className} onClick={() => void toggleFullscreen()} aria-label={label} title={label}>
      {on ? <Minimize size={size} strokeWidth={1.8} /> : <Maximize size={size} strokeWidth={1.8} />}
    </button>
  );
}
