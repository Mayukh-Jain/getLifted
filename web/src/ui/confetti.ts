import confetti from "canvas-confetti";
import { COLORS } from "./tokens";

export type ConfettiReason = "workout_completed" | "meal_saved";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function triggerConfetti(reason: ConfettiReason): boolean {
  if (prefersReducedMotion()) {
    return false;
  }

  const particleCount = reason === "workout_completed" ? 65 : 45;
  void confetti({
    particleCount,
    spread: 65,
    origin: { y: 0.72 },
    colors: [COLORS.violet, COLORS.lime, COLORS.coral, COLORS.sky],
    disableForReducedMotion: true,
  });
  return true;
}
