import { AnimatePresence, motion } from "framer-motion";
import { Button, MOTION } from "../ui";

export interface RestTimerBarProps {
  remainingSeconds: number | null;
  onSkip: () => void;
}

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function RestTimerBar({ remainingSeconds, onSkip }: RestTimerBarProps) {
  const active = remainingSeconds !== null && remainingSeconds > 0;

  return (
    <AnimatePresence>
      {active ? (
        <motion.div
          role="region"
          aria-label="Rest timer"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
          transition={{ duration: MOTION.toastDuration, ease: "easeOut" }}
          className="flex items-center justify-between gap-3 rounded-[24px] border-2 border-ink/15 bg-ink px-4 py-3 text-white shadow-sm"
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-lime">Rest timer</p>
            <p className="font-display text-2xl font-extrabold tabular-nums">
              {formatClock(remainingSeconds)}
            </p>
          </div>

          <Button
            variant="accent"
            onClick={onSkip}
            className="focus-visible:outline-lime"
          >
            Skip
          </Button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
