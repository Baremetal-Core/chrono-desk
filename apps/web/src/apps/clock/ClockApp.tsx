import { Suspense } from "react";
import { AnimatePresence, motion } from "motion/react";
import { faceById } from "../../faces/registry";
import { mixIndex } from "../../core/palette";
import { useMinute } from "../../core/ticker";
import { useAnimation } from "../../animation/profiles";
import { useDevice, type FaceId } from "../../settings/device";

/** The default screen: the chosen clock face (or, in Mix mode, faces taking turns). It unmounts whenever another app is on top. */
export default function ClockApp() {
  const { face, mixFaces, mixMinutes } = useDevice();
  const anim = useAnimation();
  const minute = useMinute();
  const list: FaceId[] = mixFaces.length ? mixFaces : ["flip"];
  const id: FaceId = face === "mix" ? list[mixIndex(minute, mixMinutes, list.length)]! : face;
  const Face = faceById(id).component;
  return (
    <AnimatePresence initial={false}>
      <motion.div key={id} style={{ position: "absolute", inset: 0 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: Math.max(0.2, anim.transitionMs / 1000) }}>
        <Suspense fallback={null}>
          <Face />
        </Suspense>
      </motion.div>
    </AnimatePresence>
  );
}
