import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { ApiError, createApiClient } from "../api/client";
import { AuthProvider } from "../lib/auth";

function makeFakeSession(userId: string, email: string, token: string): Session {
  const user: User = {
    id: userId,
    email,
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-16T00:00:00Z",
  };
  return {
    access_token: token,
    refresh_token: "refresh-token",
    expires_in: 3600,
    token_type: "bearer",
    user,
  };
}

function makeFakeSupabase(initialSession: Session | null) {
  let currentSession = initialSession;
  const listeners = new Set<(event: string, session: Session | null) => void>();

  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: currentSession },
        error: null,
      })),
      onAuthStateChange: vi.fn(
        (cb: (event: string, session: Session | null) => void) => {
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
        }
      ),
      signUp: vi.fn(async ({ email }: { email: string; password: string }) => {
        currentSession = makeFakeSession("user-new-1", email, "jwt-new-user");
        for (const cb of listeners) {
          cb("SIGNED_IN", currentSession);
        }
        return {
          data: { user: currentSession.user, session: currentSession },
          error: null,
        };
      }),
      signInWithPassword: vi.fn(async ({ email }: { email: string; password: string }) => {
        currentSession = makeFakeSession("user-existing-1", email, "jwt-existing-user");
        for (const cb of listeners) {
          cb("SIGNED_IN", currentSession);
        }
        return {
          data: { user: currentSession.user, session: currentSession },
          error: null,
        };
      }),
      signInWithOAuth: vi.fn(async () => ({ data: { provider: "google", url: "https://accounts.google.com" }, error: null })),
      signOut: vi.fn(async () => {
        currentSession = null;
        for (const cb of listeners) {
          cb("SIGNED_OUT", null);
        }
        return { error: null };
      }),
    },
  };

  return client as unknown as SupabaseClient;
}

function renderApp(initialPath: string, supabase: SupabaseClient) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider clientOverride={supabase}>
        <MemoryRouter initialEntries={[initialPath]}>
          <App />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("API client and auth/route guards", () => {
  it("attaches Bearer token to every request and parses error envelopes", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          error: { code: "unauthorized", message: "Invalid token" },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createApiClient(() => "jwt-abc-123", "http://localhost:8000");
    await expect(client.getProfile()).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "unauthorized",
    } satisfies Partial<ApiError>);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] ?? [];
    const headers = new Headers(init?.headers);
    expect(headers.get("Authorization")).toBe("Bearer jwt-abc-123");
  });

  it("redirects logged-out users to /setup", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ status: "ok" }), { status: 200 }))
    );
    const supabase = makeFakeSupabase(null);

    renderApp("/plan", supabase);

    expect(await screen.findByRole("heading", { name: "Your body basics" })).toBeTruthy();
  });

  it("lets a new user sign up, shows /setup form, and preserves session on refresh", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        if (url.endsWith("/api/v1/profile")) {
          return new Response(
            JSON.stringify({ error: { code: "profile_not_found", message: "Profile not found." } }),
            { status: 404, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    const supabase = makeFakeSupabase(null);
    const firstMount = renderApp("/plan", supabase);

    fireEvent.click(await screen.findByRole("button", { name: "Already have an account? Sign in" }));
    fireEvent.change(await screen.findByLabelText("Email"), {
      target: { value: "new@lifted.app" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "supersecret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Your body basics" })).toBeTruthy();

    // Simulate page refresh by unmounting and remounting with the same persisted Supabase session
    firstMount.unmount();
    renderApp("/setup", supabase);

    expect(await screen.findByRole("heading", { name: "Your body basics" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("sends authenticated users with a profile straight to /plan", async () => {
    const persistedSession = makeFakeSession("user-1", "pro@lifted.app", "jwt-pro");
    const supabase = makeFakeSupabase(persistedSession);

    const profileBundle = {
      profile: {
        user_id: "user-1",
        height_cm: 176,
        weight_kg: 74,
        age: 27,
        sex: "male",
        goal: "ripped",
        days_per_week: 4,
        equipment: ["bodyweight"],
        injuries: [],
        diet: "any",
        experience: "intermediate",
        created_at: "2026-12-16T00:00:00Z",
        updated_at: "2026-12-16T00:00:00Z",
      },
      targets: {
        user_id: "user-1",
        kcal: 2200,
        protein_g: 148,
        carbs_g: 260,
        fat_g: 61,
        updated_at: "2026-12-16T00:00:00Z",
      },
      plan: {
        id: "plan-1",
        user_id: "user-1",
        week_start: "2026-12-14",
        split: "upper_lower",
        status: "active",
        days: [],
      },
    };

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      }
      if (url.endsWith("/api/v1/profile")) {
        const auth = new Headers(init?.headers).get("Authorization");
        expect(auth).toBe("Bearer jwt-pro");
        return new Response(JSON.stringify(profileBundle), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp("/setup", supabase);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "No plan ready yet" })).toBeTruthy();
    });
  });
});
