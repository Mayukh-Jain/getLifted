import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    id: "user-progress-1",
    email: "lifter@lifted.app",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-16T00:00:00Z",
  };
  const session: Session = {
    access_token: "jwt-progress-1",
    refresh_token: "refresh-progress-1",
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
  return {
    id: "plan-prog-1",
    user_id: "user-progress-1",
    week_start: "2026-12-14",
    split: "upper_lower",
    status: "active",
    days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      id: `day-${weekday}`,
      weekday,
      kind: weekday === 2 || weekday === 5 || weekday === 6 ? "rest" : "upper",
      exercises:
        weekday === 2 || weekday === 5 || weekday === 6
          ? []
          : [
              {
                id: `pe-${weekday}`,
                exercise_id: "ex-bench",
                name: "Barbell Bench Press",
                muscle_group: "chest",
                equipment: "barbell",
                movement_type: "compound",
                instructions: "Press evenly.",
                sets: 3,
                rep_min: 8,
                rep_max: 10,
                rest_s: 90,
                position: 0,
              },
            ],
    })),
  };
}

function makeProfileBundle(plan: unknown) {
  return {
    profile: {
      user_id: "user-progress-1",
      height_cm: 175,
      weight_kg: 74,
      age: 26,
      sex: "male",
      goal: "ripped",
      days_per_week: 4,
      equipment: ["barbell", "dumbbell"],
      injuries: [],
      diet: "any",
      experience: "intermediate",
      created_at: "2026-12-16T00:00:00Z",
      updated_at: "2026-12-16T00:00:00Z",
    },
    targets: {
      user_id: "user-progress-1",
      kcal: 2200,
      protein_g: 148,
      carbs_g: 250,
      fat_g: 60,
      updated_at: "2026-12-16T00:00:00Z",
    },
    plan,
  };
}

function renderAppAt(route: string, supabase: SupabaseClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider clientOverride={supabase}>
        <MemoryRouter initialEntries={[route]}>
          <App />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  confettiMock.mockReset();
  vi.restoreAllMocks();
});

describe("/progress page", () => {
  it("opens from Plan header and shows empty, loading, and error states", async () => {
    const plan = makePlanFixture();
    let progressMode: "error" | "empty" = "error";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(JSON.stringify(makeProfileBundle(plan)), { status: 200 });
        }
        if (url.endsWith("/api/v1/plans/current")) {
          return new Response(JSON.stringify(plan), { status: 200 });
        }
        if (url.includes("/api/v1/workout-logs")) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.endsWith("/api/v1/progress")) {
          if (progressMode === "error") {
            return new Response(
              JSON.stringify({ error: { code: "http_500", message: "Stats offline" } }),
              { status: 500 }
            );
          }
          return new Response(
            JSON.stringify({
              streak_days: 0,
              weekly_days_trained: 0,
              weekly_days_planned: 4,
              weights: [],
              last_logged_weights: [],
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    renderAppAt("/plan", makePersistedSupabase());
    const progressLink = await screen.findByRole("link", { name: /progress/i });
    fireEvent.click(progressLink);

    expect(
      await screen.findByText("Could not load your progress", {}, { timeout: 3000 })
    ).toBeTruthy();

    progressMode = "empty";
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("No bodyweight entries yet")).toBeTruthy();
    expect(
      screen.getByText("Complete your first workout day on Plan to start your streak.")
    ).toBeTruthy();
    expect(
      screen.getByText("Tick off your exercises on Plan to fill this week's bar.")
    ).toBeTruthy();
    expect(screen.getByText("No lifts logged yet")).toBeTruthy();
    expect(screen.getByText("0 of 4 days trained")).toBeTruthy();
  });

  it("renders API streak, weekly bar, accessible weight chart, add weight flow, and +2.5 kg progression hint", async () => {
    const plan = makePlanFixture();
    const weights = [
      { user_id: "user-progress-1", date: "2026-12-10", weight_kg: 75.4 },
      { user_id: "user-progress-1", date: "2026-12-14", weight_kg: 74.8 },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(JSON.stringify(makeProfileBundle(plan)), { status: 200 });
        }
        if (url.endsWith("/api/v1/plans/current")) {
          return new Response(JSON.stringify(plan), { status: 200 });
        }
        if (url.includes("/api/v1/workout-logs")) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.endsWith("/api/v1/progress")) {
          return new Response(
            JSON.stringify({
              streak_days: 4,
              weekly_days_trained: 3,
              weekly_days_planned: 4,
              weights: [...weights],
              last_logged_weights: [
                {
                  exercise_id: "ex-bench",
                  exercise_name: "Barbell Bench Press",
                  muscle_group: "chest",
                  date: "2026-12-14",
                  reps: 10,
                  weight_kg: 60,
                  rep_min: 8,
                  rep_max: 10,
                  hit_top_rep_range: true,
                },
                {
                  exercise_id: "ex-row",
                  exercise_name: "Cable Row",
                  muscle_group: "back",
                  date: "2026-12-14",
                  reps: 9,
                  weight_kg: 45,
                  rep_min: 8,
                  rep_max: 12,
                  hit_top_rep_range: false,
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.endsWith("/api/v1/weights") && method === "POST") {
          const body = JSON.parse(String(init?.body)) as {
            date: string;
            weight_kg: number;
          };
          const created = {
            user_id: "user-progress-1",
            date: body.date,
            weight_kg: body.weight_kg,
          };
          const idx = weights.findIndex((item) => item.date === body.date);
          if (idx >= 0) {
            weights[idx] = created;
          } else {
            weights.push(created);
          }
          return new Response(JSON.stringify(created), { status: 201 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    renderAppAt("/progress", makePersistedSupabase());

    expect(await screen.findByText("Your streak")).toBeTruthy();
    expect(screen.getByText("4")).toBeTruthy();
    expect(screen.getByText("3 of 4 days trained")).toBeTruthy();

    const weeklyBar = screen.getByRole("progressbar", { name: "Weekly completion" });
    expect(weeklyBar.getAttribute("aria-valuenow")).toBe("3");
    expect(weeklyBar.getAttribute("aria-valuemax")).toBe("4");

    // Chart accessible text alternatives
    const chartSvg = screen.getByRole("img", { name: /Bodyweight trend chart/i });
    expect(chartSvg).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View weight table" }));
    expect(screen.getByRole("table", { name: "Bodyweight history table" })).toBeTruthy();

    // Exercise weights + +2.5 kg progression suggestion only when every set hit rep_max
    expect(screen.getByText("Barbell Bench Press")).toBeTruthy();
    expect(screen.getByText("60 kg")).toBeTruthy();
    expect(screen.getByText("Suggested: +2.5 kg (62.5 kg next time)")).toBeTruthy();
    expect(screen.getByText("Cable Row")).toBeTruthy();
    expect(screen.getByText("45 kg")).toBeTruthy();
    expect(screen.queryByText(/47\.5 kg/)).toBeNull();

    // Add weight button with validation and save
    fireEvent.click(screen.getByRole("button", { name: "Add weight" }));
    const weightInput = screen.getByLabelText("Weight (kg)") as HTMLInputElement;
    const dateInput = screen.getByLabelText("Date") as HTMLInputElement;

    fireEvent.change(weightInput, { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Save weight" }));
    expect(
      await screen.findByText("Enter a bodyweight between 30 and 300 kg.")
    ).toBeTruthy();

    fireEvent.change(weightInput, { target: { value: "74.3" } });
    fireEvent.change(dateInput, { target: { value: "2026-12-16" } });
    fireEvent.click(screen.getByRole("button", { name: "Save weight" }));

    await waitFor(() => {
      expect(screen.getByText("Logged 74.3 kg for 2026-12-16.")).toBeTruthy();
      expect(screen.getAllByText("74.3 kg").length).toBeGreaterThanOrEqual(2);
    });
    expect(confettiMock).not.toHaveBeenCalled();
  });
});
