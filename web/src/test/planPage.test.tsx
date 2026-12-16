import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { AuthProvider } from "../lib/auth";

const confettiMock = vi.fn();
vi.mock("canvas-confetti", () => ({
  default: (...args: unknown[]) => confettiMock(...args),
}));

function makePersistedSupabase(): SupabaseClient {
  const user: User = {
    id: "user-plan-1",
    email: "lifter@lifted.app",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-16T00:00:00Z",
  };
  const session: Session = {
    access_token: "jwt-plan-1",
    refresh_token: "refresh-plan-1",
    expires_in: 3600,
    token_type: "bearer",
    user,
  };
  return {
    auth: {
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: () => undefined } },
      })),
      signUp: vi.fn(),
      signInWithPassword: vi.fn(),
      signInWithOAuth: vi.fn(),
      signOut: vi.fn(async () => ({ error: null })),
    },
  } as unknown as SupabaseClient;
}

function makePlanFixture() {
  const today = new Date();
  const monday = new Date(today);
  const diffToMonday = (today.getDay() + 6) % 7;
  monday.setDate(today.getDate() - diffToMonday);
  const weekStart = monday.toISOString().slice(0, 10);

  const todayWeekday = diffToMonday;
  const restWeekday = (todayWeekday + 1) % 7;

  const days = Array.from({ length: 7 }, (_, weekday) => {
    if (weekday === restWeekday) {
      return {
        id: `day-${weekday}`,
        weekday,
        kind: "rest",
        exercises: [],
      };
    }
    return {
      id: `day-${weekday}`,
      weekday,
      kind: "full",
      exercises: [
        {
          id: `pe-${weekday}-1`,
          exercise_id: "ex-bench",
          name: "Barbell Bench Press",
          muscle_group: "chest",
          equipment: "barbell",
          movement_type: "compound",
          instructions: "Lower bar to mid-chest and press up.",
          sets: 3,
          rep_min: 6,
          rep_max: 10,
          rest_s: 90,
          position: 0,
        },
        {
          id: `pe-${weekday}-2`,
          exercise_id: "ex-squat",
          name: "Goblet Squat",
          muscle_group: "quadriceps",
          equipment: "dumbbell",
          movement_type: "compound",
          instructions: "Keep torso upright and squat deep.",
          sets: 3,
          rep_min: 8,
          rep_max: 12,
          rest_s: 90,
          position: 1,
        },
      ],
    };
  });

  return {
    weekStart,
    todayWeekday,
    restWeekday,
    plan: {
      id: "plan-week-1",
      user_id: "user-plan-1",
      week_start: weekStart,
      split: "full_body",
      status: "active",
      days,
    },
    profileBundle(currentPlan: unknown) {
      return {
        profile: {
          user_id: "user-plan-1",
          height_cm: 175,
          weight_kg: 72,
          age: 26,
          sex: "male",
          goal: "ripped",
          days_per_week: 3,
          equipment: ["bodyweight", "dumbbell", "barbell"],
          injuries: [],
          diet: "any",
          experience: "intermediate",
          created_at: "2026-12-16T00:00:00Z",
          updated_at: "2026-12-16T00:00:00Z",
        },
        targets: {
          user_id: "user-plan-1",
          kcal: 2200,
          protein_g: 144,
          carbs_g: 260,
          fat_g: 61,
          updated_at: "2026-12-16T00:00:00Z",
        },
        plan: currentPlan,
      };
    },
  };
}

function renderPlanApp(supabase: SupabaseClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider clientOverride={supabase}>
        <MemoryRouter initialEntries={["/plan"]}>
          <App />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  confettiMock.mockReset();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("/plan page", () => {
  it("renders loading, empty, and error states", async () => {
    const fixture = makePlanFixture();
    let mode: "empty" | "error" = "error";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(JSON.stringify(fixture.profileBundle(fixture.plan)), {
            status: 200,
          });
        }
        if (url.endsWith("/api/v1/plans/current")) {
          if (mode === "error") {
            return new Response(
              JSON.stringify({ error: { code: "http_500", message: "Server down" } }),
              { status: 500 }
            );
          }
          return new Response(
            JSON.stringify({ error: { code: "plan_not_found", message: "Not found" } }),
            { status: 404 }
          );
        }
        if (url.includes("/api/v1/workout-logs")) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.endsWith("/api/v1/progress")) {
          return new Response(
            JSON.stringify({ streak_days: 0, weights: [], last_logged_weights: [] }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    const view = renderPlanApp(makePersistedSupabase());
    expect(await screen.findByText("Loading your weekly plan…")).toBeTruthy();
    expect(
      await screen.findByText("Could not load your plan", {}, { timeout: 3000 })
    ).toBeTruthy();

    mode = "empty";
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No plan ready yet")).toBeTruthy();
    view.unmount();
  });

  it("handles 7-day strip, rest day, swap, expand, rest timer skip, persistence after refresh, and single confetti", async () => {
    const fixture = makePlanFixture();
    const persistedLogs: Array<Record<string, unknown>> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(JSON.stringify(fixture.profileBundle(fixture.plan)), {
            status: 200,
          });
        }
        if (url.endsWith("/api/v1/plans/current")) {
          return new Response(JSON.stringify(fixture.plan), { status: 200 });
        }
        if (url.includes("/api/v1/workout-logs") && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify(persistedLogs), { status: 200 });
        }
        if (url.endsWith("/api/v1/workout-logs") && init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          const existingIdx = persistedLogs.findIndex(
            (item) =>
              item.plan_exercise_id === body.plan_exercise_id && item.date === body.date
          );
          const saved = {
            id: existingIdx >= 0 ? persistedLogs[existingIdx]?.id : `log-${persistedLogs.length + 1}`,
            user_id: "user-plan-1",
            plan_exercise_id: body.plan_exercise_id,
            date: body.date,
            set_no: body.set_no,
            reps: body.reps,
            weight_kg: body.weight_kg,
            created_at: "2026-12-16T12:00:00Z",
          };
          if (existingIdx >= 0) {
            persistedLogs[existingIdx] = saved;
          } else {
            persistedLogs.push(saved);
          }
          return new Response(JSON.stringify(saved), { status: 200 });
        }
        if (url.includes("/swap") && init?.method === "POST") {
          const day = fixture.plan.days[fixture.todayWeekday];
          if (day && day.exercises[0]) {
            day.exercises[0] = {
              ...day.exercises[0],
              exercise_id: "ex-db-press",
              name: "Dumbbell Bench Press",
              equipment: "dumbbell",
              instructions: "Press dumbbells upward evenly.",
            };
            return new Response(JSON.stringify(day.exercises[0]), { status: 200 });
          }
        }
        if (url.endsWith("/api/v1/progress")) {
          return new Response(
            JSON.stringify({ streak_days: 0, weights: [], last_logged_weights: [] }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    const firstRender = renderPlanApp(makePersistedSupabase());

    expect(await screen.findByRole("heading", { name: "Full Body" })).toBeTruthy();
    expect(screen.getByText("0 of 2 exercises done")).toBeTruthy();

    // Tap rest day in 7-day strip -> shows recovery card
    const dayButtons = screen.getByRole("navigation", { name: "Week days" }).querySelectorAll("button");
    const restButton = dayButtons[fixture.restWeekday];
    expect(restButton).toBeTruthy();
    if (restButton) fireEvent.click(restButton);
    expect(await screen.findByRole("heading", { name: "Rest and recover" })).toBeTruthy();

    // Return to today
    const todayButton = dayButtons[fixture.todayWeekday];
    if (todayButton) fireEvent.click(todayButton);
    expect(await screen.findByText("Barbell Bench Press")).toBeTruthy();

    // Swap first exercise
    fireEvent.click(screen.getByRole("button", { name: "Swap Barbell Bench Press" }));
    expect(await screen.findByText("Dumbbell Bench Press")).toBeTruthy();

    // Expand first exercise card -> instructions & weight/reps inputs
    fireEvent.click(screen.getAllByRole("button", { name: /Instructions & log set/i })[0]!);
    expect(screen.getByText("Press dumbbells upward evenly.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Weight (kg)"), { target: { value: "42.5" } });
    fireEvent.change(screen.getByLabelText("Reps"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Save set" }));

    await waitFor(() => {
      expect(screen.getByText("1 of 2 exercises done")).toBeTruthy();
    });
    expect(confettiMock).not.toHaveBeenCalled();

    // Tick second exercise via checkbox -> completes day -> confetti fires once
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]!);

    await waitFor(() => {
      expect(screen.getByText("2 of 2 exercises done")).toBeTruthy();
    });
    expect(confettiMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Workout complete!")).toBeTruthy();

    // Simulate page refresh -> ticked state persists and confetti does NOT re-fire
    firstRender.unmount();
    renderPlanApp(makePersistedSupabase());

    expect(await screen.findByText("2 of 2 exercises done")).toBeTruthy();
    expect(confettiMock).toHaveBeenCalledTimes(1);
  });

  it("starts 90s rest timer on tick and stops on Skip or unmount", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fixture = makePlanFixture();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(JSON.stringify(fixture.profileBundle(fixture.plan)), {
            status: 200,
          });
        }
        if (url.endsWith("/api/v1/plans/current")) {
          return new Response(JSON.stringify(fixture.plan), { status: 200 });
        }
        if (url.includes("/api/v1/workout-logs") && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.endsWith("/api/v1/workout-logs") && init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(
            JSON.stringify({
              id: "log-1",
              user_id: "user-plan-1",
              plan_exercise_id: body.plan_exercise_id,
              date: body.date,
              set_no: body.set_no,
              reps: body.reps,
              weight_kg: body.weight_kg,
              created_at: "2026-12-16T12:00:00Z",
            }),
            { status: 200 }
          );
        }
        if (url.endsWith("/api/v1/progress")) {
          return new Response(
            JSON.stringify({ streak_days: 0, weights: [], last_logged_weights: [] }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    const view = renderPlanApp(makePersistedSupabase());
    const tickButton = await screen.findByRole("checkbox", {
      name: "Mark Barbell Bench Press complete",
    });

    fireEvent.click(tickButton);
    expect(await screen.findByText("1:30")).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByText("1:28")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Rest timer" })).toBeNull();
    });

    const clearSpy = vi.spyOn(window, "clearInterval");
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Mark Barbell Bench Press complete" })
    );
    expect(await screen.findByRole("region", { name: "Rest timer" })).toBeTruthy();
    view.unmount();
    expect(clearSpy).toHaveBeenCalled();
  });
});
