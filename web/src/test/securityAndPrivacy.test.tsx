import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { AuthProvider } from "../lib/auth";

function makePersistedSupabase() {
  const user: User = {
    id: "user-sec-1",
    email: "privacy@lifted.app",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-16T00:00:00Z",
  };
  let session: Session | null = {
    access_token: "jwt-sec-1",
    refresh_token: "refresh-sec-1",
    expires_in: 3600,
    token_type: "bearer",
    user,
  };
  const listeners = new Set<(event: string, nextSession: Session | null) => void>();

  const client = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
      onAuthStateChange: vi.fn((cb: (event: string, nextSession: Session | null) => void) => {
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
      signUp: vi.fn(),
      signInWithPassword: vi.fn(),
      signInWithOAuth: vi.fn(),
      signOut: vi.fn(async () => {
        session = null;
        for (const cb of listeners) {
          cb("SIGNED_OUT", null);
        }
        return { error: null };
      }),
    },
  };

  return { client: client as unknown as SupabaseClient, signOutSpy: client.auth.signOut };
}

function makeProfileBundle() {
  return {
    profile: {
      user_id: "user-sec-1",
      height_cm: 175,
      weight_kg: 72,
      age: 26,
      sex: "male",
      goal: "ripped",
      days_per_week: 3,
      equipment: ["bodyweight"],
      injuries: [],
      diet: "any",
      experience: "beginner",
      created_at: "2026-12-16T00:00:00Z",
      updated_at: "2026-12-16T00:00:00Z",
    },
    targets: {
      user_id: "user-sec-1",
      kcal: 2100,
      protein_g: 144,
      carbs_g: 230,
      fat_g: 58,
      updated_at: "2026-12-16T00:00:00Z",
    },
    plan: {
      id: "plan-sec-1",
      user_id: "user-sec-1",
      week_start: "2026-12-14",
      split: "full_body",
      status: "active",
      days: [],
    },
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
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("Security, Privacy, Settings, and Disclaimers", () => {
  it("shows estimates, not medical advice notes on /eat and /log and renders /privacy details", async () => {
    const { client } = makePersistedSupabase();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(JSON.stringify(makeProfileBundle()), { status: 200 });
        }
        if (url.endsWith("/api/v1/targets")) {
          return new Response(JSON.stringify(makeProfileBundle().targets), { status: 200 });
        }
        if (url.includes("/api/v1/recommendations/meals")) {
          return new Response(
            JSON.stringify([
              {
                slot: "breakfast",
                meal_name: "Oats",
                kcal: 300,
                protein_g: 12,
                carbs_g: 45,
                fat_g: 6,
                items: [
                  {
                    food_id: "f-1",
                    name: "Oats",
                    serving: "40 g",
                    servings: 2,
                    kcal: 300,
                    protein_g: 12,
                    carbs_g: 45,
                    fat_g: 6,
                  },
                ],
              },
            ]),
            { status: 200 }
          );
        }
        if (url.includes("/api/v1/meals")) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes("/api/v1/foods")) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    const eatView = renderAppAt("/eat", client);
    expect(await screen.findByText(/estimates, not medical advice/i)).toBeTruthy();
    eatView.unmount();

    const logView = renderAppAt("/log", client);
    expect(await screen.findByText(/estimates, not medical advice/i)).toBeTruthy();
    logView.unmount();

    renderAppAt("/privacy", client);
    expect(await screen.findByRole("heading", { name: "Your data & privacy" })).toBeTruthy();
    expect(screen.getByText(/sends your search to Google Gemini/i)).toBeTruthy();
    expect(screen.getByText(/cleaned image to Google Gemini/i)).toBeTruthy();
    expect(screen.getByText(/Vercel Web Analytics/i)).toBeTruthy();
    expect(screen.getByText(/Supabase/i)).toBeTruthy();
    expect(screen.getByText(/Delete my data/i)).toBeTruthy();
  });

  it("deletes all account data via Settings confirmation dialog and redirects to /setup", async () => {
    const { client, signOutSpy } = makePersistedSupabase();
    window.localStorage.setItem("getlifted.celebratedDays", JSON.stringify(["plan-sec-1:2026-12-16"]));
    let deleteCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(JSON.stringify(makeProfileBundle()), { status: 200 });
        }
        if (url.endsWith("/api/v1/account") && method === "DELETE") {
          deleteCalls += 1;
          return new Response(null, { status: 204 });
        }
        return new Response("{}", { status: 404 });
      })
    );

    renderAppAt("/settings", client);

    const deleteButton = await screen.findByRole("button", { name: "Delete my data" });
    fireEvent.click(deleteButton);

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toBeTruthy();

    // Cancel closes dialog without calling DELETE /account
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(deleteCalls).toBe(0);

    // Reopen and confirm permanent deletion
    fireEvent.click(screen.getByRole("button", { name: "Delete my data" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete everything" }));

    await waitFor(() => {
      expect(deleteCalls).toBe(1);
      expect(signOutSpy).toHaveBeenCalledTimes(1);
    });
    expect(window.localStorage.getItem("getlifted.celebratedDays")).toBeNull();
    expect(await screen.findByRole("heading", { name: "Your body basics" })).toBeTruthy();
  });
});
