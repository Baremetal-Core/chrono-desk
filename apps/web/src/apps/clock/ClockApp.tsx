import { Suspense } from "react";
import { faceById } from "../../faces/registry";
import { useDevice } from "../../settings/device";

/** The default screen: the chosen clock face. It unmounts whenever another app is on top. */
export default function ClockApp() {
  const { face } = useDevice();
  const Face = faceById(face).component;
  return (
    <Suspense fallback={null}>
      <Face />
    </Suspense>
  );
}
