import { useState, type ReactNode } from "react";
import { useT } from "../i18n";
import styles from "./controls.module.css";

export function Row({ label, hint, scope, children }: { label: string; hint?: string; scope?: "device" | "shared"; children: ReactNode }) {
  const t = useT();
  return (
    <div className={styles.row}>
      <div className={styles.rowText}>
        <div className={styles.label}>
          {label}
          {scope && <span className={`${styles.badge} ${scope === "shared" ? styles.shared : ""}`}>{scope === "shared" ? t("shared") : t("device")}</span>}
        </div>
        {hint && <div className={styles.hint}>{hint}</div>}
      </div>
      <div className={styles.rowControl}>{children}</div>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className={styles.seg}>
      {options.map((o) => (
        <button key={o.value} className={o.value === value ? styles.segOn : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={value} className={`${styles.toggle} ${value ? styles.toggleOn : ""}`} onClick={() => onChange(!value)}>
      <i />
    </button>
  );
}

export function Stepper({ value, onChange, min, max, step, format }: { value: number; onChange: (v: number) => void; min: number; max: number; step: number; format?: (v: number) => string }) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v * 100) / 100));
  return (
    <div className={styles.stepper}>
      <button onClick={() => onChange(clamp(value - step))} disabled={value <= min}>
        −
      </button>
      <span>{format ? format(value) : value}</span>
      <button onClick={() => onChange(clamp(value + step))} disabled={value >= max}>
        +
      </button>
    </div>
  );
}

export function Button({ children, onClick, disabled, primary }: { children: ReactNode; onClick?: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <button className={`${styles.btn} ${primary ? styles.primary : ""}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export function TextInput({ value, onChange, placeholder, type = "text", width = 520 }: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; width?: number }) {
  return <input className={styles.input} style={{ width }} type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} autoComplete="off" />;
}

/** Runs an async action and reports saved/failed feedback. */
export function useAction() {
  const t = useT();
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setMsg(t("saved"));
    } catch (e) {
      setMsg(`${t("failed")}: ${e instanceof Error ? e.message : String(e)}`);
    }
    setTimeout(() => setMsg(null), 3500);
  };
  return { msg, run };
}
