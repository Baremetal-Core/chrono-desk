import type { SVGProps } from "react";
import type { IconKind } from "../core/wmo";

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 64): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: "0 0 64 64",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 3.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
});

const Cloud = () => <path d="M18 46h28a10 10 0 0 0 .8-19.97A14 14 0 0 0 19.5 24 11 11 0 0 0 18 46Z" fill="currentColor" fillOpacity={0.18} />;

export const IconClock = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="32" cy="32" r="22" />
    <path d="M32 18v15l10 6" />
  </svg>
);
export const IconWeather = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="24" cy="24" r="8" />
    <path d="M24 8v4M10 24H6M12 12l3 3M36 12l-3 3" />
    <Cloud />
  </svg>
);
export const IconCalendar = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="9" y="13" width="46" height="42" rx="7" />
    <path d="M9 26h46M22 8v10M42 8v10" />
    <path d="M24 38l5 5 11-11" />
  </svg>
);
export const IconHome = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M10 30 32 11l22 19v22a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V30Z" />
    <path d="M26 55V38h12v17" />
  </svg>
);
export const IconSystem = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M10 44a22 22 0 1 1 44 0" />
    <path d="M32 44l11-14" />
    <circle cx="32" cy="44" r="3" fill="currentColor" />
  </svg>
);
export const IconServers = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="10" y="10" width="44" height="18" rx="4" />
    <rect x="10" y="36" width="44" height="18" rx="4" />
    <path d="M18 19h.01M18 45h.01M28 19h16M28 45h16" />
  </svg>
);
export const IconEnergy = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M36 6 14 36h16l-4 22 24-32H34l2-20Z" fill="currentColor" fillOpacity={0.15} />
  </svg>
);
export const IconSettings = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="32" cy="32" r="9" />
    <path d="M32 8v7M32 49v7M8 32h7M49 32h7M15 15l5 5M44 44l5 5M15 49l5-5M44 20l5-5" />
  </svg>
);
export const IconGrid = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="10" y="10" width="17" height="17" rx="4" />
    <rect x="37" y="10" width="17" height="17" rx="4" />
    <rect x="10" y="37" width="17" height="17" rx="4" />
    <rect x="37" y="37" width="17" height="17" rx="4" />
  </svg>
);
export const IconBack = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M38 12 18 32l20 20" />
  </svg>
);
export const IconBulb = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M22 40c-5-3-8-8-8-14a18 18 0 0 1 36 0c0 6-3 11-8 14v6H22v-6ZM25 54h14" />
  </svg>
);
export const IconPower = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M32 10v20M20 17a20 20 0 1 0 24 0" />
  </svg>
);
export const IconPlay = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M22 14v36l30-18-30-18Z" fill="currentColor" fillOpacity={0.2} />
  </svg>
);
export const IconFan = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="32" cy="32" r="4" />
    <path d="M32 28c-6-12 6-20 8-10 1 5-3 8-8 10ZM36 32c12-6 20 6 10 8-5 1-8-3-10-8ZM32 36c6 12-6 20-8 10-1-5 3-8 8-10ZM28 32c-12 6-20-6-10-8 5-1 8 3 10 8Z" />
  </svg>
);
export const IconSnow = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M32 8v48M11 20l42 24M11 44l42-24" />
  </svg>
);
export const IconTv = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="8" y="14" width="48" height="31" rx="5" />
    <path d="M22 54h20M32 45v9" />
  </svg>
);

/** Weather glyphs (day/night aware). */
export function WeatherGlyph({ kind, night = false, size = 96 }: { kind: IconKind; night?: boolean; size?: number }) {
  const sun = night ? (
    <path d="M38 12a14 14 0 1 0 14 22A18 18 0 0 1 38 12Z" fill="#cfd8ff" stroke="none" />
  ) : (
    <g stroke="#ffc400" strokeWidth={3.5}>
      <circle cx="24" cy="24" r="9" fill="#ffd54a" />
      <path d="M24 7v4M24 37v4M7 24h4M37 24h4M12 12l3 3M33 33l3 3M12 36l3-3M33 15l3-3" />
    </g>
  );
  const cloud = (c = "#c8d2ea", f = 0.95) => (
    <path d="M18 48h28a10 10 0 0 0 .8-19.97A14 14 0 0 0 19.5 26 11 11 0 0 0 18 48Z" fill={c} fillOpacity={f} stroke="none" />
  );
  const drops = (n: number, color = "#6cc7ff") => (
    <g stroke={color} strokeWidth={3.5}>
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={`M${22 + i * 10} 52l-3 8`} />
      ))}
    </g>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {kind === "clear" && <g transform="translate(8 8) scale(1.3)">{sun}</g>}
      {kind === "partly" && (
        <>
          <g transform="scale(.9)">{sun}</g>
          <g transform="translate(4 4)">{cloud()}</g>
        </>
      )}
      {(kind === "cloudy" || kind === "fog") && cloud()}
      {kind === "fog" && (
        <g stroke="#9aa6c4" strokeWidth={3.5}>
          <path d="M12 52h40M18 58h30" />
        </g>
      )}
      {(kind === "drizzle" || kind === "rain" || kind === "showers") && (
        <>
          {cloud("#aab6d4")}
          {drops(kind === "drizzle" ? 2 : 3)}
        </>
      )}
      {kind === "snow" && (
        <>
          {cloud("#c8d2ea")}
          <g fill="#fff" stroke="none">
            <circle cx="22" cy="54" r="2.6" />
            <circle cx="32" cy="58" r="2.6" />
            <circle cx="42" cy="54" r="2.6" />
          </g>
        </>
      )}
      {kind === "thunder" && (
        <>
          {cloud("#8f9cc0")}
          <path d="M34 42l-8 12h8l-4 9 12-15h-8l4-6Z" fill="#ffd54a" stroke="none" />
        </>
      )}
    </svg>
  );
}

export const IconEye = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 32s10-16 28-16 28 16 28 16-10 16-28 16S4 32 4 32Z" />
    <circle cx="32" cy="32" r="8" />
  </svg>
);
export const IconEyeOff = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M10 10l44 44M26 18.5A30 30 0 0 1 32 16c18 0 28 16 28 16a46 46 0 0 1-8 9.5M17 22A46 46 0 0 0 4 32s10 16 28 16a28 28 0 0 0 11-2.2" />
    <path d="M27 27a8 8 0 0 0 10 10" />
  </svg>
);
