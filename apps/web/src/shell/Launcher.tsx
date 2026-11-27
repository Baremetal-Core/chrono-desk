import { motion } from "motion/react";
import { useAnimation, stagger } from "../animation/profiles";
import { useT } from "../i18n";
import { useShared } from "../settings/shared";
import { APPS, type AppId } from "../apps/registry";
import styles from "./Launcher.module.css";

export function Launcher({ onOpen }: { onOpen: (id: AppId) => void }) {
  const { config } = useShared();
  const anim = useAnimation();
  const t = useT();
  const order = config.appOrder.filter((id) => APPS[id]);
  return (
    <motion.div
      className={styles.launcher}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: anim.transitionMs / 1000 }}
    >
      <div className={styles.grid}>
        {order.map((id, i) => {
          const app = APPS[id];
          return (
            <motion.button
              key={id}
              className={styles.tile}
              style={{ backgroundImage: `linear-gradient(145deg, ${app.accent[0]}, ${app.accent[1]})` }}
              initial={{ opacity: 0, y: 80, rotateX: -25, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ ...anim.spring, delay: stagger(i, anim) / 1000 }}
              whileTap={{ scale: 0.94 }}
              onClick={() => onOpen(id)}
            >
              <motion.span layoutId={`icon-${id}`} className={styles.icon}>
                <app.Icon size={168} />
              </motion.span>
              <span className={styles.name}>{t(app.nameKey)}</span>
            </motion.button>
          );
        })}
      </div>
    </motion.div>
  );
}
