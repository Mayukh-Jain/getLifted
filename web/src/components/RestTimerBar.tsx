import { useEffect, useRef, useState } from "react";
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

  const [mini,setMini] = useState(false);
  const [sound,setSound] = useState(false);
  const audio = useRef<AudioContext>();
  const last = useRef(0);
  const maximum = useRef(0);
  useEffect(() => () => {void audio.current?.close();},[]);
  useEffect(() => {
    if (last.current === 1 && !active) {
      navigator.vibrate?.(80);
      const ctx = sound && audio.current;
      if (ctx) {
        const tone = ctx.createOscillator();
        const level = ctx.createGain();
        level.gain.value = .07;
        tone.connect(level).connect(ctx.destination);
        tone.frequency.value = 660;
        tone.start();
        tone.stop(ctx.currentTime + .18);
      }
    }
    last.current = remainingSeconds ?? 0;
    maximum.current = active ? Math.max(maximum.current,last.current) : 0;
  },[remainingSeconds,active,sound]);
  return (
    <AnimatePresence>
      {active ? (
        <motion.div
          data-mini={mini}
          role="region"
          aria-label="Rest timer"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
          transition={{ duration: MOTION.toastDuration, ease: "easeOut" }}
          className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-1 rounded-[24px] border-2 border-ink/15 bg-ink px-4 py-3 text-white shadow-sm"
        >
          <button aria-label={mini ? "Expand timer" : "Minimize timer"} className="min-h-11" onClick={() => setMini(!mini)}>
            <span className="block text-xs font-bold uppercase tracking-wide text-lime">Rest timer</span>
            <span key={remainingSeconds} className="countdown block font-display text-2xl font-extrabold tabular-nums">
              {formatClock(remainingSeconds)}
            </span>
          </button>
          {!mini && clock && <div className="flex gap-1">
            <button className="size-11" onClick={() => clock.adjust(-15)}>−15s</button>
            <button className="min-h-11 px-1" onClick={clock.toggle}>{clock.paused ? "Resume" : "Pause"}</button>
            <button className="size-11" onClick={() => clock.adjust(15)}>+15s</button>
          </div>}
          <Button
            variant="accent"
            onClick={() => {last.current=0;onSkip();}}
            className="focus-visible:outline-lime"
          >
            Skip
          </Button>
          {!mini && <div className="rest-track">
            <progress aria-label="Remaining rest" max={Math.max(maximum.current,remainingSeconds)} value={remainingSeconds}/>
            <button aria-pressed={sound} onClick={() => {
              if (!sound && window.AudioContext) {
                audio.current ??= new AudioContext();
                void audio.current.resume();
              }
              setSound(!sound);
            }}>Sound {sound ? "on" : "off"}</button>
          </div>}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
