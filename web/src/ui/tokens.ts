export const COLORS = {
  canvas: "#F4F1FF",
  ink: "#1B1433",
  violet: "#5B3DF5",
  lime: "#D6F74A",
  coral: "#FF9B82",
  sky: "#A8E4FF",
  white: "#FFFFFF",
} as const;

export const MOTION = {
  pressScale: 0.94,
  pressDuration: 0.12,
  cardRiseDuration: 0.28,
  popDuration: 0.26,
  ringDuration: 0.35,
  toastDuration: 0.22,
} as const;

export type TabKey = "plan" | "eat" | "log";

export interface TabDefinition {
  key: TabKey;
  to: string;
  label: string;
}

export const TAB_ITEMS: readonly TabDefinition[] = [
  { key: "plan", to: "/plan", label: "Plan" },
  { key: "eat", to: "/eat", label: "Eat" },
  { key: "log", to: "/log", label: "Log" },
];
