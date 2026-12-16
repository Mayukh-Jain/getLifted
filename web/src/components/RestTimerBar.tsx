import { AnimatePresence, motion } from "framer-motion";
import { Button, MOTION } from "../ui";

export interface RestTimerBarProps {
  remainingSeconds: number | null;
  onSkip: () => void;
  clock?: { paused: boolean; toggle: () => void; adjust: (seconds: number) => void };
}

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function RestTimerBar({ remainingSeconds, onSkip, clock }: RestTimerBarProps) {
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
          className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-1 rounded-[24px] border-2 border-ink/15 bg-ink px-4 py-3 text-white shadow-sm"
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-lime">Rest timer</p>
            <p className="font-display text-2xl font-extrabold tabular-nums">
              {formatClock(remainingSeconds)}
            </p>
          </div>

          {clock && <div className="flex gap-1">
            <button className="size-11" onClick={() => clock.adjust(-15)}>−15s</button>
            <button className="min-h-11 px-1" onClick={clock.toggle}>{clock.paused ? "Resume" : "Pause"}</button>
            <button className="size-11" onClick={() => clock.adjust(15)}>+15s</button>
          </div>}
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
