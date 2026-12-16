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

function makeFakeSupabase() {
  let currentSession: Session | null = null;
  const listeners = new Set<(event: string, session: Session | null) => void>();

  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: currentSession },
        error: null,
      })),
      onAuthStateChange: vi.fn((cb: (event: string, session: Session | null) => void) => {
        listeners.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                listeners.delete(cb);
              },
            },
          },
        };
      }),
      signUp: vi.fn(async ({ email }: { email: string; password: string }) => {
        const user: User = {
          id: "user-onboard-1",
          email,
          app_metadata: {},
          user_metadata: {},
          aud: "authenticated",
          created_at: "2026-12-16T00:00:00Z",
        };
        currentSession = {
          access_token: "jwt-onboard-1",
          refresh_token: "refresh-1",
          expires_in: 3600,
          token_type: "bearer",
          user,
        };
        for (const cb of listeners) {
          cb("SIGNED_IN", currentSession);
        }
        return { data: { user, session: currentSession }, error: null };
      }),
      signInWithPassword: vi.fn(),
      signInWithOAuth: vi.fn(async () => ({ data: { provider: "google", url: "" }, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
    },
  };

  return client as unknown as SupabaseClient;
}

function renderOnboarding(supabase: SupabaseClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider clientOverride={supabase}>
        <MemoryRouter initialEntries={["/setup"]}>
          <App />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  confettiMock.mockReset();
  vi.restoreAllMocks();
});

describe("/setup onboarding wizard", () => {
  it("blocks invalid inputs inline with friendly messages", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ status: "ok" }), { status: 200 }))
    );

    renderOnboarding(makeFakeSupabase());

    fireEvent.change(await screen.findByLabelText("Height (cm)"), { target: { value: "80" } });
    fireEvent.change(screen.getByLabelText("Weight (kg)"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Age (years)"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByText("Enter a height between 100 and 250 cm.")).toBeTruthy();
    expect(screen.getByText("Enter a weight between 30 and 300 kg.")).toBeTruthy();
    expect(screen.getByText("Enter a whole age between 13 and 100.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your body basics" })).toBeTruthy();
  });

  it("walks through all 4 steps, signs up, posts profile without confetti, and lands on /plan", async () => {
    let savedBundle: unknown = null;

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      }
      if (url.endsWith("/api/v1/profile") && (!init?.method || init.method === "GET")) {
        if (!savedBundle) {
          return new Response(
            JSON.stringify({ error: { code: "profile_not_found", message: "Profile not found." } }),
            { status: 404, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify(savedBundle), { status: 200 });
      }
      if (url.endsWith("/api/v1/profile") && init?.method === "POST") {
        const auth = new Headers(init.headers).get("Authorization");
        expect(auth).toBe("Bearer jwt-onboard-1");
        const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
        expect(sent.goal).toBe("strength");
        expect(sent.days_per_week).toBe(5);
        expect(sent.injuries).toEqual(["knee"]);
        expect(sent.diet).toBe("veg");
        expect(sent.equipment).toEqual([
          "bodyweight",
          "dumbbell",
          "barbell",
          "machine",
          "cable",
          "band",
        ]);

        savedBundle = {
          profile: {
            user_id: "user-onboard-1",
            ...sent,
            created_at: "2026-12-16T00:00:00Z",
            updated_at: "2026-12-16T00:00:00Z",
          },
          targets: {
            user_id: "user-onboard-1",
            kcal: 2700,
            protein_g: 144,
            carbs_g: 360,
            fat_g: 75,
            updated_at: "2026-12-16T00:00:00Z",
          },
          plan: {
            id: "plan-1",
            user_id: "user-onboard-1",
            week_start: "2026-12-14",
            split: "push_pull_legs",
            status: "active",
            days: [],
          },
        };
        return new Response(JSON.stringify(savedBundle), { status: 201 });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderOnboarding(makeFakeSupabase());

    // Step 1: Basics
    fireEvent.change(await screen.findByLabelText("Height (cm)"), { target: { value: "180" } });
    fireEvent.change(screen.getByLabelText("Weight (kg)"), { target: { value: "80" } });
    fireEvent.change(screen.getByLabelText("Age (years)"), { target: { value: "28" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    // Step 2: Goal cards + Days per week split description
    expect(screen.getByRole("heading", { name: "Pick your goal" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Get stronger/i }));
    fireEvent.click(screen.getByRole("button", { name: "5" }));
    expect(screen.getByText(/Push \/ Pull \/ Legs split/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    // Step 3: Equipment, injuries, diet
    expect(screen.getByRole("heading", { name: /Gear, injuries & food/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Full gym/i }));
    fireEvent.click(screen.getByRole("button", { name: "Knee" }));
    fireEvent.click(screen.getByRole("button", { name: "Veg" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    // Step 4: Inline validation on account creation, then valid submit -> /plan
    expect(screen.getByRole("heading", { name: "Save your plan" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Build my week" }));
    expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
    expect(screen.getByText("Password must be at least 6 characters.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "alex@lifted.app" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "strongpass1" } });
    fireEvent.click(screen.getByRole("button", { name: "Build my week" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "No plan ready yet" })).toBeTruthy();
    });
    expect(confettiMock).not.toHaveBeenCalled();
  });

  it("switches Step 4 cleanly to Sign in mode and submits via signInWithPassword", async () => {
    const signUpSpy = vi.fn();
    const signInSpy = vi.fn(async () => ({
      data: {
        user: { id: "user-existing" } as User,
        session: {
          access_token: "jwt-existing",
          refresh_token: "ref",
          expires_in: 3600,
          token_type: "bearer",
          user: { id: "user-existing", email: "returning@lifted.app" } as User,
        } as Session,
      },
      error: null,
    }));

    const supabase = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
        onAuthStateChange: vi.fn(() => ({
          data: { subscription: { unsubscribe: () => undefined } },
        })),
        signUp: signUpSpy,
        signInWithPassword: signInSpy,
        signInWithOAuth: vi.fn(),
        signOut: vi.fn(async () => ({ error: null })),
      },
    } as unknown as SupabaseClient;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(
            JSON.stringify({
              profile: {
                user_id: "user-existing",
                height_cm: 175,
                weight_kg: 72,
                age: 26,
                sex: "male",
                goal: "fit",
                days_per_week: 4,
                equipment: ["bodyweight", "dumbbell"],
                injuries: [],
                diet: "any",
                experience: "intermediate",
                created_at: "2026-12-16T00:00:00Z",
                updated_at: "2026-12-16T00:00:00Z",
              },
              targets: {
                user_id: "user-existing",
                kcal: 2200,
                protein_g: 130,
                carbs_g: 250,
                fat_g: 60,
                updated_at: "2026-12-16T00:00:00Z",
              },
              plan: {
                id: "plan-existing",
                user_id: "user-existing",
                week_start: "2026-12-14",
                split: "upper_lower",
                status: "active",
                days: [],
              },
            }),
            { status: 201 }
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    renderOnboarding(supabase);

    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByRole("heading", { name: "Save your plan" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      screen.getByRole("heading", { name: "Sign in to build your plan" })
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "returning@lifted.app" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in & build week" }));

    await waitFor(() => {
      expect(signInSpy).toHaveBeenCalledTimes(1);
    });
    expect(signUpSpy).not.toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "No plan ready yet" })).toBeTruthy();
  });
});
