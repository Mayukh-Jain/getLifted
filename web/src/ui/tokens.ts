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

export type TabKey = "home" | "plan" | "eat" | "log" | "progress";

export interface TabDefinition {
  key: TabKey;
  to: string;
  label: string;
}

export const TAB_ITEMS: readonly TabDefinition[] = [
  { key: "home", to: "/", label: "Home" },
  { key: "plan", to: "/plan", label: "Workout" },
  { key: "log", to: "/log", label: "Log" },
  { key: "eat", to: "/eat", label: "Meals" },
  { key: "progress", to: "/progress", label: "Progress" },
];
