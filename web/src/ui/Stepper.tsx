import { motion } from "framer-motion";
import { MOTION } from "./tokens";

export interface StepperProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onChange: (nextValue: number) => void;
  disabled?: boolean;
}

export function Stepper({
  label,
  value,
  min = 0,
  max = 999,
  step = 1,
  unit = "",
  onChange,
  disabled = false,
}: StepperProps) {
  const canDecrease = !disabled && value - step >= min;
  const canIncrease = !disabled && value + step <= max;

  const formatValue = (num: number): string => {
    const rounded = Math.round(num * 100) / 100;
    return unit ? `${rounded} ${unit}` : String(rounded);
  };

  return (
    <div className="inline-flex items-center justify-between gap-3 rounded-full border-2 border-ink/15 bg-white p-1.5">
      <motion.button
        type="button"
        aria-label={`Decrease ${label}`}
        disabled={!canDecrease}
        onClick={() => onChange(Math.max(min, Math.round((value - step) * 100) / 100))}
        whileTap={canDecrease ? { scale: MOTION.pressScale } : undefined}
        transition={{ duration: MOTION.pressDuration }}
        className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-lg font-extrabold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
          canDecrease
            ? "cursor-pointer bg-canvas text-ink hover:bg-sky/50"
            : "cursor-not-allowed bg-canvas/50 text-ink/35"
        }`}
      >
        −
      </motion.button>

      <div className="min-w-[64px] text-center" aria-live="polite">
        <span className="sr-only">{label}: </span>
        <span className="font-display text-base font-extrabold text-ink">
          {formatValue(value)}
        </span>
      </div>

      <motion.button
        type="button"
        aria-label={`Increase ${label}`}
        disabled={!canIncrease}
        onClick={() => onChange(Math.min(max, Math.round((value + step) * 100) / 100))}
        whileTap={canIncrease ? { scale: MOTION.pressScale } : undefined}
        transition={{ duration: MOTION.pressDuration }}
        className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-lg font-extrabold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
          canIncrease
            ? "cursor-pointer bg-lime text-ink hover:bg-lime/80"
            : "cursor-not-allowed bg-canvas/50 text-ink/35"
        }`}
      >
        +
      </motion.button>
    </div>
  );
}
