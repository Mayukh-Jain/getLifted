import type { ReactNode } from "react";
import { motion, type HTMLMotionProps } from "framer-motion";
import { MOTION } from "./tokens";

export type ButtonVariant = "primary" | "accent" | "ghost";
export type ButtonSize = "md" | "lg";

export interface ButtonProps
  extends Omit<HTMLMotionProps<"button">, "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "bg-ink text-white hover:bg-ink/90",
  accent: "bg-lime text-ink hover:bg-lime/90 border-2 border-ink/15",
  ghost: "bg-white/85 text-ink border-2 border-ink/20 hover:bg-white",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: "min-h-[44px] px-5 py-2.5 text-sm",
  lg: "min-h-[48px] px-6 py-3 text-base",
};

export function Button({
  variant = "primary",
  size = "md",
  fullWidth = false,
  loading = false,
  disabled = false,
  type = "button",
  className = "",
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <motion.button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      whileTap={isDisabled ? undefined : { scale: MOTION.pressScale }}
      transition={{ duration: MOTION.pressDuration }}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-bold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
        VARIANT_CLASSES[variant]
      } ${SIZE_CLASSES[size]} ${fullWidth ? "w-full" : ""} ${
        isDisabled ? "cursor-not-allowed opacity-55" : "cursor-pointer"
      } ${className}`}
      {...rest}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : null}
      <span>{children}</span>
    </motion.button>
  );
}
