import { motion } from "motion/react";
import { LayoutDashboard } from "lucide-react";
import { useAnimation, stagger } from "../animation/profiles";
import { useT } from "../i18n";
import { useEffective } from "../settings/effective";
import { APPS, type AppId } from "../apps/registry";
import styles from "./Launcher.module.css";

export function Launcher({ onOpen, onDashboard }: { onOpen: (id: AppId) => void; onDashboard: () => void }) {
  const eff = useEffective();
  const anim = useAnimation();
  const t = useT();
  const order = eff.visibleApps.filter((id) => APPS[id]);
  return (
    <motion.div
      className={styles.launcher}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: anim.transitionMs / 1000 }}
    >
      <div className={styles.grid}>
        <motion.button
          className={styles.tile}
          style={{ backgroundImage: "linear-gradient(145deg, #8ab9ec, #3f5f8f)" }}
          initial={{ opacity: 0, y: 80, rotateX: -25, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={anim.spring}
          whileTap={{ scale: 0.94 }}
          onClick={onDashboard}
        >
          <span className={styles.icon}>
            <LayoutDashboard size={100} strokeWidth={1.6} />
          </span>
          <span className={styles.name}>{t("dashboard")}</span>
        </motion.button>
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
              transition={{ ...anim.spring, delay: stagger(i + 1, anim) / 1000 }}
              whileTap={{ scale: 0.94 }}
              onClick={() => onOpen(id)}
            >
              <motion.span layoutId={`icon-${id}`} className={styles.icon}>
                <app.Icon size={110} />
              </motion.span>
              <span className={styles.name}>{t(app.nameKey)}</span>
            </motion.button>
          );
        })}
      </div>
    </motion.div>
  );
}
