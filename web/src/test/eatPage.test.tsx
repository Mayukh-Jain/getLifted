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
    id: "user-eat-1",
    email: "eater@lifted.app",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-16T00:00:00Z",
  };
  const session: Session = {
    access_token: "jwt-eat-1",
    refresh_token: "refresh-eat-1",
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

const PROFILE_BUNDLE = {
  profile: {
    user_id: "user-eat-1",
    height_cm: 175,
    weight_kg: 72,
    age: 26,
    sex: "male",
    goal: "fit",
    days_per_week: 4,
    equipment: ["bodyweight"],
    injuries: [],
    diet: "veg",
    experience: "intermediate",
    created_at: "2026-12-16T00:00:00Z",
    updated_at: "2026-12-16T00:00:00Z",
  },
  targets: {
    user_id: "user-eat-1",
    kcal: 2000,
    protein_g: 130,
    carbs_g: 240,
    fat_g: 55,
    updated_at: "2026-12-16T00:00:00Z",
  },
  plan: {
    id: "plan-1",
    user_id: "user-eat-1",
    week_start: "2026-12-14",
    split: "upper_lower",
    status: "active",
    days: [],
  },
};

const VEG_MEALS = [
  {
    slot: "breakfast",
    meal_name: "Moong Dal Chilla + Oats",
    kcal: 450,
    protein_g: 25,
    carbs_g: 60,
    fat_g: 10,
    items: [
      {
        food_id: "10000000-0000-0000-0000-000000000001",
        name: "Moong Dal Chilla",
        serving: "1 medium (70 g)",
        servings: 2,
        kcal: 300,
        protein_g: 17,
        carbs_g: 39,
        fat_g: 8,
      },
      {
        food_id: "10000000-0000-0000-0000-000000000002",
        name: "Oats (Rolled Oats Dry)",
        serving: "40 g",
        servings: 1,
        kcal: 150,
        protein_g: 8,
        carbs_g: 21,
        fat_g: 2,
      },
    ],
  },
  {
    slot: "lunch",
    meal_name: "Paneer + Roti",
    kcal: 650,
    protein_g: 40,
    carbs_g: 65,
    fat_g: 24,
    items: [
      {
        food_id: "10000000-0000-0000-0000-000000000003",
        name: "Paneer (Raw/Cottage Cheese)",
        serving: "100 g",
        servings: 1.5,
        kcal: 400,
        protein_g: 28,
        carbs_g: 5,
        fat_g: 22,
      },
    ],
  },
  {
    slot: "snack",
    meal_name: "Low-Fat Curd + Banana",
    kcal: 300,
    protein_g: 20,
    carbs_g: 42,
    fat_g: 4,
    items: [
      {
        food_id: "10000000-0000-0000-0000-000000000004",
        name: "Low-Fat Curd",
        serving: "1 katori (150 g)",
        servings: 2,
        kcal: 144,
        protein_g: 12,
        carbs_g: 14,
        fat_g: 4,
      },
    ],
  },
  {
    slot: "dinner",
    meal_name: "Dal + Rice",
    kcal: 600,
    protein_g: 45,
    carbs_g: 75,
    fat_g: 12,
    items: [
      {
        food_id: "10000000-0000-0000-0000-000000000005",
        name: "Moong Dal (Cooked)",
        serving: "1 katori (150 g)",
        servings: 2,
        kcal: 280,
        protein_g: 18,
        carbs_g: 44,
        fat_g: 3,
      },
    ],
  },
];

const ANY_MEALS = [
  {
    ...VEG_MEALS[0],
    meal_name: "Boiled Eggs + Poha",
  },
  {
    ...VEG_MEALS[1],
    meal_name: "Grilled Chicken Breast + Rice",
  },
  VEG_MEALS[2]!,
  VEG_MEALS[3]!,
];

function renderEatApp(supabase: SupabaseClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider clientOverride={supabase}>
        <MemoryRouter initialEntries={["/eat"]}>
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

describe("/eat page", () => {
  it("renders loading, error, and empty states", async () => {
    let mode: "error" | "empty" = "error";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(JSON.stringify(PROFILE_BUNDLE), { status: 200 });
        }
        if (url.endsWith("/api/v1/targets")) {
          if (mode === "error") {
            return new Response(
              JSON.stringify({ error: { code: "http_500", message: "Targets failed" } }),
              { status: 500 }
            );
          }
          return new Response(JSON.stringify(PROFILE_BUNDLE.targets), { status: 200 });
        }
        if (url.includes("/api/v1/recommendations/meals")) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes("/api/v1/meals")) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    renderEatApp(makePersistedSupabase());
    expect(await screen.findByText("Loading your meal plan…")).toBeTruthy();
    expect(
      await screen.findByText("Could not load meals", {}, { timeout: 3000 })
    ).toBeTruthy();

    mode = "empty";
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No meal ideas yet")).toBeTruthy();
  });

  it("logs and undoes meals optimistically, switches diet chips, and swaps alternatives", async () => {
    const savedMeals: Array<Record<string, unknown>> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(JSON.stringify(PROFILE_BUNDLE), { status: 200 });
        }
        if (url.endsWith("/api/v1/targets")) {
          return new Response(JSON.stringify(PROFILE_BUNDLE.targets), { status: 200 });
        }
        if (url.includes("/api/v1/recommendations/meals/alternatives")) {
          return new Response(
            JSON.stringify([
              {
                food_id: "10000000-0000-0000-0000-000000000099",
                name: "Rajma (Kidney Bean Curry)",
                serving: "1 katori (150 g)",
                kcal: 210,
                protein_g: 10.5,
                carbs_g: 31,
                fat_g: 4.5,
                diet_tags: ["veg", "any"],
              },
            ]),
            { status: 200 }
          );
        }
        if (url.includes("/api/v1/recommendations/meals")) {
          const isAny = url.includes("diet=any");
          return new Response(JSON.stringify(isAny ? ANY_MEALS : VEG_MEALS), {
            status: 200,
          });
        }
        if (url.includes("/api/v1/meals") && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify(savedMeals), { status: 200 });
        }
        if (url.endsWith("/api/v1/meals") && init?.method === "POST") {
          const created = {
            id: "meal-saved-1",
            user_id: "user-eat-1",
            date: new Date().toISOString().slice(0, 10),
            slot: "breakfast",
            photo_path: null,
            description: "Moong Dal Chilla + Oats",
            items: VEG_MEALS[0]!.items,
            kcal: 450,
            protein_g: 25,
            carbs_g: 60,
            fat_g: 10,
            confirmed: true,
            created_at: "2026-12-16T12:00:00Z",
          };
          savedMeals.push(created);
          return new Response(JSON.stringify(created), { status: 201 });
        }
        if (url.includes("/api/v1/meals/") && init?.method === "DELETE") {
          savedMeals.splice(0, savedMeals.length);
          return new Response(null, { status: 204 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    renderEatApp(makePersistedSupabase());

    expect(await screen.findByRole("heading", { name: "2000 kcal left" })).toBeTruthy();
    expect(screen.getByText("130 g protein left today")).toBeTruthy();
    expect(screen.getByText("Moong Dal Chilla + Oats")).toBeTruthy();

    // Log breakfast -> optimistic update subtracts 450 kcal & 25 g protein
    const logButtons = screen.getAllByRole("button", { name: "Log it" });
    fireEvent.click(logButtons[0]!);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "1550 kcal left" })).toBeTruthy();
      expect(screen.getByText("105 g protein left today")).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "Eaten" })).toBeTruthy();
    expect(confettiMock).toHaveBeenCalledTimes(1);

    // Tap Eaten again -> DELETE undoes and restores 2000 kcal & 130 g protein
    fireEvent.click(screen.getByRole("button", { name: "Eaten" }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "2000 kcal left" })).toBeTruthy();
      expect(screen.getByText("130 g protein left today")).toBeTruthy();
    });

    // Swap Lunch -> calls alternatives and updates Lunch card
    fireEvent.click(screen.getByRole("button", { name: "Swap Lunch" }));
    expect(await screen.findByText("Rajma (Kidney Bean Curry)")).toBeTruthy();

    // Switch diet chip to Any -> refetches recommendations
    fireEvent.click(screen.getByRole("button", { name: "Any" }));
    expect(await screen.findByText("Grilled Chicken Breast + Rice")).toBeTruthy();
  });
});
