import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { Key } from "../i18n";
import type { FaceId } from "../settings/device";

export interface FaceDef {
  id: FaceId;
  nameKey: Key;
  component: LazyExoticComponent<ComponentType>;
}

/** Add a clock face by creating a component and registering it here. */
export const FACES: FaceDef[] = [
  { id: "flip", nameKey: "faceFlip", component: lazy(() => import("./flip/FlipClock")) },
  { id: "flipCalendar", nameKey: "faceFlipCalendar", component: lazy(() => import("./calendar/FlipCalendar")) },
  { id: "digital", nameKey: "faceDigital", component: lazy(() => import("./digital/Digital")) },
  { id: "sevenSeg", nameKey: "faceSevenSeg", component: lazy(() => import("./sevenseg/SevenSeg")) },
  { id: "weatherBackdrop", nameKey: "faceWeatherBackdrop", component: lazy(() => import("./weatherfx/WeatherBackdrop")) },
  { id: "analog", nameKey: "faceAnalog", component: lazy(() => import("./analog/Analog")) },
  { id: "nixie", nameKey: "faceNixie", component: lazy(() => import("./nixie/Nixie")) },
  { id: "board", nameKey: "faceBoard", component: lazy(() => import("./board/Board")) },
  { id: "words", nameKey: "faceWords", component: lazy(() => import("./words/Words")) },
  { id: "scenic", nameKey: "faceScenic", component: lazy(() => import("./scenic/Scenic")) },
];

export const faceById = (id: FaceId): FaceDef => FACES.find((f) => f.id === id) ?? FACES[0]!;
