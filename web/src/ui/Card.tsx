import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { MOTION } from "./tokens";

export type CardVariant = "white" | "canvas" | "violet" | "lime" | "coral" | "sky";

export interface CardProps {
  variant?: CardVariant;
  className?: string;
  animateOnMount?: boolean;
  children: ReactNode;
}

const CARD_CLASSES: Record<CardVariant, string> = {
  white: "bg-white text-ink border-2 border-ink/10",
  canvas: "bg-canvas text-ink border-2 border-ink/12",
  violet: "bg-violet text-white border-2 border-violet",
  lime: "bg-lime text-ink border-2 border-ink/15",
  coral: "bg-coral text-ink border-2 border-ink/15",
  sky: "bg-sky text-ink border-2 border-ink/15",
};

export function Card({
  variant = "white",
  className = "",
  animateOnMount = false,
  children,
}: CardProps) {
  return (
    <motion.div
      initial={animateOnMount ? { opacity: 0, y: 12 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: MOTION.cardRiseDuration, ease: "easeOut" }}
      className={`panel rounded-[24px] p-6 shadow-sm ${CARD_CLASSES[variant]} ${className}`}
    >
      {children}
    </motion.div>
  );
}
