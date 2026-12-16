import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { MOTION } from "./tokens";

export interface ChipProps {
  selected: boolean;
  onToggle: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}

export function Chip({
  selected,
  onToggle,
  disabled = false,
  className = "",
  children,
}: ChipProps) {
  return (
    <motion.button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onToggle}
      whileTap={disabled ? undefined : { scale: MOTION.pressScale }}
      transition={{ duration: MOTION.pressDuration }}
      className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
        selected
          ? "border-violet bg-violet text-white"
          : "border-ink/20 bg-white text-ink hover:border-ink/40"
      } ${disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer"} ${className}`}
    >
      {selected ? (
        <motion.span
          key="checked"
          initial={{ scale: 0.6 }}
          animate={{ scale: [0.6, 1.15, 1] }}
          transition={{ duration: MOTION.popDuration }}
          aria-hidden="true"
          className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-lime text-ink"
        >
          <svg viewBox="0 0 16 16" className="h-3 w-3 fill-none stroke-current" strokeWidth="2.5">
            <path d="M3.5 8.5L6.5 11.5L12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </motion.span>
      ) : null}
      <span>{children}</span>
    </motion.button>
  );
}
