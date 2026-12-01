import { useCallback, useState } from "react";
import type { HaEntity, HaPurifier } from "@chrono-desk/shared";
import { PurifierPanel, PurifierTile } from "./Purifier";
import { useT } from "../i18n";
import { useAuth } from "../settings/auth";
import { useHaCommands } from "../settings/useHaCommands";
import { OPTIMISTIC_POWER } from "../core/haOptimistic";
import { tileIcon } from "../ui/haIcons";
import { LightSheet, PairSheet, ThermostatSheet } from "./HomeControls";
import type { HomeTile } from "./model";
import s from "./HomeTiles.module.css";

const SWITCH_KINDS = new Set<HomeTile["kind"]>(["light", "switch", "fan"]);
/** Power and energy readings belong to the Energy card, not to the smart home. */
export const isHomeTile = (t: HomeTile) => t.kind !== "power" && t.kind !== "energy";

type SheetState = { kind: "pair" } | { kind: "purifier" } | { kind: "climate" | "light"; id: string } | null;

/** Whether a tile has a control panel beyond on/off (opened by tapping the tile body, as in Apple Home). */
export const hasPanel = (e: HaEntity | undefined) => !!e && (e.domain === "climate" || (e.domain === "light" && !!e.dimmable));

/**
 * Smart home tiles shared by the dashboard card and the full-screen Home app.
 * Like Apple Home on macOS: the icon (and, in the app, the switch) toggles instantly; the rest of the tile opens the device's
 * panel when it has one (AC thermostat, dimmable light), and otherwise toggles too. Unpaired displays explain pairing.
 */
export function HomeTiles({ tiles, live, variant, onSettings, purifier }: { tiles: HomeTile[]; live: boolean; variant: "card" | "app"; onSettings?: () => void; purifier?: HaPurifier | null }) {
  const t = useT();
  const { can } = useAuth();
  const { ha, run, stateOf, runPurifier } = useHaCommands();
  const control = live && can("control");
  const [sheet, setSheet] = useState<SheetState>(null);
  const close = useCallback(() => setSheet(null), []);
  const byId = new Map((ha?.entities ?? []).map((e) => [e.id, e]));
  const sheetEntity = sheet && (sheet.kind === "climate" || sheet.kind === "light") ? byId.get(sheet.id) : undefined;

  return (
    <>
      <div className={s.tiles} data-variant={variant}>
        {purifier && (
          <PurifierTile
            p={purifier}
            live={live}
            variant={variant}
            tileClass={s}
            onOpen={() => setSheet(control ? { kind: "purifier" } : { kind: "pair" })}
            onToggle={() => (control ? runPurifier({ action: "power", value: !purifier.power }) : setSheet({ kind: "pair" }))}
          />
        )}
        {tiles.filter(isHomeTile).map((tile) => {
          const Icon = tileIcon(tile.kind, tile.icon);
          const cmd = stateOf(tile.id);
          const entity = byId.get(tile.id);
          const climate = entity?.domain === "climate";
          const usable = live && !!entity && !tile.unavailable && (tile.toggleable || climate);
          const panel = usable && hasPanel(entity);
          const switchable = SWITCH_KINDS.has(tile.kind) && !tile.unavailable;
          const toggle = (e: React.MouseEvent) => {
            e.stopPropagation(); // never open the Smart Home app from a tile control
            if (!control) return setSheet({ kind: "pair" });
            // Predictable switches take every tap (they coalesce); one-shot actions ignore repeats until confirmed.
            if (OPTIMISTIC_POWER.has(entity!.domain) || cmd.kind !== "pending") void run(entity!, { entityId: tile.id, action: "toggle" });
          };
          const open = (e: React.MouseEvent) => {
            if (!panel) return toggle(e);
            e.stopPropagation();
            if (!control) return setSheet({ kind: "pair" });
            setSheet({ kind: climate ? "climate" : "light", id: tile.id });
          };
          return (
            <div
              key={tile.id}
              className={s.tile}
              data-active={tile.active}
              data-unavailable={tile.unavailable}
              data-kind={tile.kind}
              data-switch={switchable}
              data-cmd={cmd.kind}
              data-usable={usable}
              data-noswipe={usable || undefined}
            >
              {usable && <button className={s.hit} onClick={open} aria-label={`${tile.name}: ${tile.value}`} aria-busy={cmd.kind === "pending" || undefined} />}
              <div className={s.inner}>
                {/* On the dashboard the tile's colour already says on/off: no switch, more room for the name. */}
                {switchable && variant === "app" && (
                  <span className={s.top}>
                    <b>{tile.active ? t("on") : t("off")}</b>
                    {usable ? <button className={s.switch} data-on={tile.active} onClick={toggle} tabIndex={-1} aria-hidden /> : <i className={s.switch} data-on={tile.active} />}
                  </span>
                )}
                {usable && panel ? (
                  <button className={s.icon} onClick={toggle} aria-label={`${tile.active ? t("turnOff") : t("turnOn")} ${tile.name}`}>
                    <Icon size={variant === "app" ? 34 : 30} strokeWidth={1.8} />
                  </button>
                ) : (
                  <span className={s.icon}>
                    <Icon size={variant === "app" ? 34 : 30} strokeWidth={1.8} />
                  </span>
                )}
                <span className={s.name} title={tile.name}>
                  {tile.name}
                </span>
                <span className={s.line}>
                  {!switchable && <b className={s.value}>{tile.value}</b>}
                  {cmd.kind === "unconfirmed" ? (
                    <span className={s.warn}>{t("cmdUnconfirmed")}</span>
                  ) : cmd.kind === "failed" ? (
                    <span className={s.warn}>{t("cmdFailed", { e: cmd.error })}</span>
                  ) : (
                    tile.detail && <span className={tile.estimated ? s.estimated : s.detail}>{tile.detail}</span>
                  )}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      {sheet?.kind === "purifier" && <PurifierPanel onClose={close} />}
      {sheet?.kind === "pair" && <PairSheet onClose={close} onSettings={onSettings && (() => (close(), onSettings()))} />}
      {sheet?.kind === "climate" && sheetEntity && <ThermostatSheet entity={sheetEntity} cmd={stateOf(sheetEntity.id)} run={(a) => void run(sheetEntity, a)} onClose={close} />}
      {sheet?.kind === "light" && sheetEntity && <LightSheet entity={sheetEntity} cmd={stateOf(sheetEntity.id)} run={(a) => void run(sheetEntity, a)} onClose={close} />}
    </>
  );
}
