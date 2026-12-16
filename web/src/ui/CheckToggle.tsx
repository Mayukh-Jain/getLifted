import { motion } from "framer-motion";
import { MOTION } from "./tokens";

export interface CheckToggleProps {
  checked: boolean;
  label: string;
  onToggle: () => void;
  disabled?: boolean;
}

export function CheckToggle({
  checked,
  label,
  onToggle,
  disabled = false,
}: CheckToggleProps) {
  return (
    <motion.button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={onToggle}
      whileTap={disabled ? undefined : { scale: MOTION.pressScale }}
      transition={{ duration: MOTION.pressDuration }}
      className={`inline-flex min-h-[44px] items-center gap-3 rounded-2xl border-2 px-4 py-2 text-left text-sm font-bold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
        checked
          ? "border-ink/20 bg-lime text-ink"
          : "border-ink/15 bg-white text-ink hover:border-ink/35"
      } ${disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer"}`}
    >
      <span
        aria-hidden="true"
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
          checked ? "border-ink bg-ink text-lime" : "border-ink/40 bg-white text-transparent"
        }`}
      >
        {checked ? (
          <motion.svg
            key="tick"
            initial={{ scale: 0.55 }}
            animate={{ scale: [0.55, 1.18, 1] }}
            transition={{ duration: MOTION.popDuration }}
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5 fill-none stroke-current"
            strokeWidth="2.5"
          >
            <path d="M3.5 8.5L6.5 11.5L12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
          </motion.svg>
        ) : null}
      </span>
      <span>{label}</span>
    </motion.button>
  );
}
