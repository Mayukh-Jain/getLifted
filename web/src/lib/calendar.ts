export const DAY_TITLES: Record<string, string> = {
  full: "Full Body",
  upper: "Upper Body",
  lower: "Lower Body",
  push: "Push Day",
  pull: "Pull Day",
  legs: "Leg Day",
  rest: "Rest Day",
};

export function todayWeekdayIndex(): number {
  return (new Date().getDay() + 6) % 7;
}

export function addDaysIso(isoDate: string, offsetDays: number): string {
  const parts = isoDate.split("-").map(Number);
  const year = parts[0] ?? 2026;
  const month = (parts[1] ?? 1) - 1;
  const day = parts[2] ?? 1;
  const d = new Date(Date.UTC(year, month, day + offsetDays));
  return d.toISOString().slice(0, 10);
}

export function todayIso(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
