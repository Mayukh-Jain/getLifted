import { AnimatePresence, motion } from "framer-motion";
import { MOTION } from "./tokens";

export type ToastTone = "success" | "info" | "warning";

export interface ToastProps {
  open: boolean;
  title: string;
  description?: string;
  tone?: ToastTone;
  onClose?: () => void;
}

const TONE_CLASSES: Record<ToastTone, string> = {
  success: "bg-lime text-ink border-ink/20",
  info: "bg-sky text-ink border-ink/20",
  warning: "bg-coral text-ink border-ink/20",
};

export function Toast({
  open,
  title,
  description,
  tone = "info",
  onClose,
}: ToastProps) {
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          role={tone === "warning" ? "alert" : "status"}
          aria-live="polite"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 6 }}
          transition={{ duration: MOTION.toastDuration, ease: "easeOut" }}
          className={`flex items-start justify-between gap-3 rounded-[20px] border-2 px-4 py-3 shadow-sm ${TONE_CLASSES[tone]}`}
        >
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-extrabold text-ink">{title}</p>
            {description ? (
              <p className="mt-0.5 text-sm font-semibold text-ink/90">{description}</p>
            ) : null}
          </div>

          {onClose ? (
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={onClose}
              className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full text-base font-extrabold text-ink hover:bg-white/50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              ×
            </button>
          ) : null}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
