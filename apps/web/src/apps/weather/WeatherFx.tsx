import { useEffect, useRef } from "react";
import type { FxKind } from "../../core/wmo";
import { useAnimation } from "../../animation/profiles";

interface P {
  x: number;
  y: number;
  v: number;
  s: number;
  d: number;
}

/**
 * Canvas particle weather (rain, snow, storm). Frame-capped by the animation profile, stops while the tab
 * is hidden and is fully torn down on unmount, so it costs nothing when not on screen.
 */
export function WeatherFx({ kind, width = 1920, height = 948 }: { kind: FxKind; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const anim = useAnimation();

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || kind === "none" || kind === "fog" || !anim.ambient) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const snow = kind === "snow";
    const count = snow ? 140 : kind === "storm" ? 320 : 220;
    const ps: P[] = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      v: snow ? 40 + Math.random() * 60 : 900 + Math.random() * 700,
      s: snow ? 2 + Math.random() * 4 : 1 + Math.random() * 2,
      d: Math.random() * Math.PI * 2,
    }));
    let flash = 0;
    let raf = 0;
    let last = performance.now();
    const interval = 1000 / anim.fxFps;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = now - last;
      if (dt < interval || document.hidden) return;
      last = now;
      const k = dt / 1000;
      ctx.clearRect(0, 0, width, height);
      if (kind === "storm" && flash <= 0 && Math.random() < 0.004) flash = 1;
      if (flash > 0) {
        ctx.fillStyle = `rgba(200,215,255,${flash * 0.22})`;
        ctx.fillRect(0, 0, width, height);
        flash -= k * 3;
      }
      ctx.strokeStyle = "rgba(160,200,255,0.45)";
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 1.6;
      for (const p of ps) {
        p.y += p.v * k;
        if (snow) {
          p.d += k;
          p.x += Math.sin(p.d) * 20 * k;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.s, 0, 6.283);
          ctx.fill();
        } else {
          p.x -= p.v * 0.18 * k;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + p.v * 0.018, p.y - p.v * 0.04 * p.s * 0.5);
          ctx.stroke();
        }
        if (p.y > height) {
          p.y = -20;
          p.x = Math.random() * (width + 300);
        }
        if (p.x < -20) p.x = width + 20;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, width, height);
    };
  }, [kind, anim.ambient, anim.fxFps, width, height]);

  return <canvas ref={ref} width={width} height={height} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />;
}
