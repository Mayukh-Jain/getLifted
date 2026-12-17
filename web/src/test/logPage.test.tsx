import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { AuthProvider } from "../lib/auth";
import { compressImageUnderLimit, MAX_CLIENT_UPLOAD_BYTES } from "../lib/imageCompression";

const confettiMock = vi.fn();
vi.mock("canvas-confetti", () => ({
  default: (...args: unknown[]) => confettiMock(...args),
}));

function makePersistedSupabase(): SupabaseClient {
  const user: User = {
    id: "user-log-1",
    email: "logger@lifted.app",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-16T00:00:00Z",
  };
  const session: Session = {
    access_token: "jwt-log-1",
    refresh_token: "refresh-log-1",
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
    user_id: "user-log-1",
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
    user_id: "user-log-1",
    kcal: 2200,
    protein_g: 130,
    carbs_g: 270,
    fat_g: 60,
    updated_at: "2026-12-16T00:00:00Z",
  },
  plan: {
    id: "plan-1",
    user_id: "user-log-1",
    week_start: "2026-12-14",
    split: "upper_lower",
    status: "active",
    days: [],
  },
};

const ESTIMATES = [
  {
    name: "Roti (Whole Wheat)",
    serving: "1 medium (35 g)",
    kcal: 105,
    protein_g: 3.4,
    carbs_g: 20.5,
    fat_g: 1.2,
  },
  {
    name: "Dal (Cooked Toor/Yellow Dal)",
    serving: "1 katori (150 g)",
    kcal: 155,
    protein_g: 8.5,
    carbs_g: 24.0,
    fat_g: 2.5,
  },
];

function renderLogApp(supabase: SupabaseClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider clientOverride={supabase}>
        <MemoryRouter initialEntries={["/log"]}>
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

describe("/log page", () => {
  it("analyzes photo, adjusts servings, matches/adds foods, revokes object URL, and saves meal to /eat", async () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:meal-preview-1");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);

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
        if (url.endsWith("/api/v1/foods/estimate")) {
          return new Response(JSON.stringify(ESTIMATES), { status: 200 });
        }
        if (url.endsWith("/api/v1/meals/analyze") && init?.method === "POST") {
          return new Response(
            JSON.stringify({
              estimate: true,
              photo_path: "user-log-1/photo-1.jpg",
              description: "2 rotis and mystery side",
              items: [
                {
                  dish_name: "Roti (Whole Wheat)",
                  matched: true,
                  food_id: "10000000-0000-0000-0000-000000000001",
                  matched_food_name: "Roti (Whole Wheat)",
                  serving: "1 medium (35 g)",
                  servings: 2,
                  kcal: 210,
                  protein_g: 6.8,
                  carbs_g: 41.0,
                  fat_g: 2.4,
                },
                {
                  dish_name: "Homemade Mystery Dal",
                  matched: false,
                  food_id: null,
                  matched_food_name: null,
                  serving: null,
                  servings: 1,
                  kcal: null,
                  protein_g: null,
                  carbs_g: null,
                  fat_g: null,
                },
              ],
              total_kcal: 210,
              total_protein_g: 6.8,
              total_carbs_g: 41.0,
              total_fat_g: 2.4,
            }),
            { status: 200 }
          );
        }
        if (url.includes("/api/v1/recommendations/meals")) {
          return new Response(
            JSON.stringify([
              {
                slot: "breakfast",
                meal_name: "Roti",
                kcal: 105,
                protein_g: 3.4,
                carbs_g: 20.5,
                fat_g: 1.2,
                items: [
                  {
                    food_id: "10000000-0000-0000-0000-000000000001",
                    name: "Roti (Whole Wheat)",
                    serving: "1 medium (35 g)",
                    servings: 1,
                    kcal: 105,
                    protein_g: 3.4,
                    carbs_g: 20.5,
                    fat_g: 1.2,
                  },
                ],
              },
            ]),
            { status: 200 }
          );
        }
        if (url.includes("/api/v1/meals") && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify(savedMeals), { status: 200 });
        }
        if (url.endsWith("/api/v1/meals") && init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          const created = {
            id: "meal-saved-log-1",
            user_id: "user-log-1",
            date: body.date,
            slot: body.slot,
            photo_path: body.photo_path,
            description: body.description,
            items: [],
            kcal: 418,
            protein_g: 17.0,
            carbs_g: 75.3,
            fat_g: 5.5,
            confirmed: true,
            created_at: "2026-12-16T12:00:00Z",
          };
          savedMeals.push(created);
          return new Response(JSON.stringify(created), { status: 201 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    const view = renderLogApp(makePersistedSupabase());
    expect(await screen.findByRole("heading", { name: "Log a meal" })).toBeTruthy();

    const fileInput = screen.getByLabelText("Meal photo");
    const photoFile = new File(["fake-jpeg-data"], "lunch.jpg", { type: "image/jpeg" });
    fireEvent.change(fileInput, { target: { files: [photoFile] } });
    expect(createUrlSpy).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("Short description"), {
      target: { value: "2 rotis and dal" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Analyze meal" }));

    expect(await screen.findByText("Homemade Mystery Dal")).toBeTruthy();
    expect(screen.getByText("Unmatched")).toBeTruthy();
    expect(savedMeals).toHaveLength(0);

    // Adjust Roti servings from 2 -> 2.5 using Stepper
    fireEvent.click(screen.getByRole("button", { name: "Increase Servings for Roti (Whole Wheat)" }));

    // Match the unmatched item using Pick food match + Add food search
    fireEvent.click(screen.getByRole("button", { name: "Pick food match" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Add Dal (Cooked Toor/Yellow Dal)" })
    );

    // Estimated total should now be 2.5*105 + 155 = 263 + 155 = 418 kcal
    await waitFor(() => {
      expect(screen.getByText("418")).toBeTruthy();
    });
    expect(savedMeals).toHaveLength(0);

    // Choose Dinner slot and press Save meal
    fireEvent.click(screen.getByRole("button", { name: "Dinner" }));
    fireEvent.click(screen.getByRole("button", { name: "Save meal" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", {name:"Daily nutrition"})).toBeTruthy();
    });
    expect(vi.mocked(fetch).mock.calls.find(([url, init]) =>
      String(url).endsWith("/api/v1/meals") && init?.method === "POST")?.[1]?.body)
      .toContain(JSON.stringify(ESTIMATES[1]));
    expect(savedMeals).toHaveLength(1);
    expect(savedMeals[0]?.slot).toBe("dinner");
    expect(confettiMock).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(revokeUrlSpy).toHaveBeenCalledWith("blob:meal-preview-1");
  });

  it("shows friendly message when analysis fails and lets user save manual meal", async () => {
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
        if (url.endsWith("/api/v1/foods/estimate")) {
          return new Response(JSON.stringify(ESTIMATES), { status: 200 });
        }
        if (url.endsWith("/api/v1/meals/analyze") && init?.method === "POST") {
          return new Response(
            JSON.stringify({ error: { code: "vision_invalid_output", message: "Upstream fail" } }),
            { status: 502 }
          );
        }
        if (url.includes("/api/v1/recommendations/meals")) {
          return new Response(
            JSON.stringify([
              {
                slot: "lunch",
                meal_name: "Roti",
                kcal: 105,
                protein_g: 3.4,
                carbs_g: 20.5,
                fat_g: 1.2,
                items: [
                  {
                    food_id: "10000000-0000-0000-0000-000000000001",
                    name: "Roti (Whole Wheat)",
                    serving: "1 medium (35 g)",
                    servings: 1,
                    kcal: 105,
                    protein_g: 3.4,
                    carbs_g: 20.5,
                    fat_g: 1.2,
                  },
                ],
              },
            ]),
            { status: 200 }
          );
        }
        if (url.includes("/api/v1/meals") && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify(savedMeals), { status: 200 });
        }
        if (url.endsWith("/api/v1/meals") && init?.method === "POST") {
          const created = {
            id: "meal-manual-1",
            user_id: "user-log-1",
            date: new Date().toISOString().slice(0, 10),
            slot: "lunch",
            photo_path: null,
            description: "Roti (Whole Wheat)",
            items: [],
            kcal: 105,
            protein_g: 3.4,
            carbs_g: 20.5,
            fat_g: 1.2,
            confirmed: true,
            created_at: "2026-12-16T12:00:00Z",
          };
          savedMeals.push(created);
          return new Response(JSON.stringify(created), { status: 201 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    renderLogApp(makePersistedSupabase());
    expect(await screen.findByRole("heading", { name: "Log a meal" })).toBeTruthy();

    const fileInput = screen.getByLabelText("Meal photo");
    fireEvent.change(fileInput, {
      target: { files: [new File(["img"], "bad.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze meal" }));

    expect(await screen.findByText("Could not read your photo")).toBeTruthy();

    const searches = () => vi.mocked(fetch).mock.calls
      .map(([url]) => String(url)).filter(url => url.endsWith("/api/v1/foods/estimate"));
    expect(searches()).toEqual([]);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "ro" } });
    fireEvent.change(input, { target: { value: "roti" } });
    fireEvent.click(await screen.findByRole("button", { name: "Add Roti (Whole Wheat)" }, { timeout: 3000 }));
    expect(searches()).toEqual([expect.stringContaining("/foods/estimate")]);
    fireEvent.click(screen.getByRole("button", { name: "Save meal" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", {name:"Daily nutrition"})).toBeTruthy();
    });
    expect(savedMeals).toHaveLength(1);
  });

  it("compresses large images under 1.5 MB via canvas", async () => {
    const bigBytes = new Uint8Array(2 * 1024 * 1024);
    const bigFile = new File([bigBytes], "huge.png", { type: "image/png" });

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({
        width: 2400,
        height: 1800,
        close: () => undefined,
      }))
    );

    const drawImage = vi.fn();
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage }),
          toBlob: (cb: (b: Blob | null) => void) => {
            cb(new Blob([new Uint8Array(400_000)], { type: "image/jpeg" }));
          },
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    });

    const compressed = await compressImageUnderLimit(bigFile);
    expect(compressed.type).toBe("image/jpeg");
    expect(compressed.size).toBeLessThanOrEqual(MAX_CLIENT_UPLOAD_BYTES);
    expect(drawImage).toHaveBeenCalledTimes(1);
  });
});
