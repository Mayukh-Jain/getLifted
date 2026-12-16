import { motion } from "framer-motion";
import { COLORS, MOTION } from "./tokens";

export type ProgressRingTone = "violet" | "ink" | "coral" | "sky";

export interface ProgressRingProps {
  value: number;
  max: number;
  label: string;
  sublabel?: string;
  size?: number;
  strokeWidth?: number;
  tone?: ProgressRingTone;
}

const TONE_STROKES: Record<ProgressRingTone, string> = {
  violet: COLORS.violet,
  ink: COLORS.ink,
  coral: "#D94F30",
  sky: "#0E7490",
};

export function ProgressRing({
  value,
  max,
  label,
  sublabel,
  size = 112,
  strokeWidth = 10,
  tone = "violet",
}: ProgressRingProps) {
  const safeMax = max > 0 ? max : 1;
  const clamped = Math.max(0, Math.min(value, safeMax));
  const ratio = clamped / safeMax;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.round(clamped)}
      className="inline-flex flex-col items-center gap-2"
    >
      <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(27, 20, 51, 0.12)"
            strokeWidth={strokeWidth}
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={TONE_STROKES[tone]}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: dashOffset }}
            transition={{ duration: MOTION.ringDuration, ease: "easeOut" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-display text-xl font-extrabold leading-none text-ink">
            {Math.round(ratio * 100)}%
          </span>
          {sublabel ? (
            <span className="mt-1 text-xs font-bold text-ink/80">{sublabel}</span>
          ) : null}
        </div>
      </div>
      <span className="text-sm font-bold text-ink">{label}</span>
    </div>
  );
}
