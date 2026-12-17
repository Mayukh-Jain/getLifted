import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { WeightLineChart } from "../components/WeightLineChart";
import { AuthProvider } from "../lib/auth";
import { CheckToggle, TabBar, Toast, triggerConfetti } from "../ui";

const confettiMock = vi.fn();
vi.mock("canvas-confetti", () => ({
  default: (...args: unknown[]) => confettiMock(...args),
}));

afterEach(() => {
  cleanup();
  confettiMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("UI components, reduced motion, and /styleguide coverage", () => {
  it("renders CheckToggle checked/disabled/unchecked, TabBar onSelect, and Toast close", () => {
    const toggleSpy = vi.fn();
    const tabSpy = vi.fn();
    const closeSpy = vi.fn();

    render(
      <div>
        <CheckToggle checked={false} label="Warmup set" onToggle={toggleSpy} />
        <CheckToggle checked disabled label="Locked set" onToggle={toggleSpy} />
        <TabBar activeTab="eat" onSelect={tabSpy} />
        <Toast open tone="warning" title="Watch out" onClose={closeSpy} />
        <WeightLineChart
          entries={[{ user_id: "u1", date: "2026-12-16", weight_kg: 72.5 }]}
        />
      </div>
    );

    const warmup = screen.getByRole("checkbox", { name: "Warmup set" });
    expect(warmup.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(warmup);
    expect(toggleSpy).toHaveBeenCalledTimes(1);

    const locked = screen.getByRole("checkbox", { name: "Locked set" });
    expect(locked.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(locked);
    expect(toggleSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Log" }));
    expect(tabSpy).toHaveBeenCalledWith("log");

    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(closeSpy).toHaveBeenCalledTimes(1);

    expect(
      screen.getByText("Log one more weigh-in on another day to draw a trend line.")
    ).toBeTruthy();
  });

  it("suppresses confetti when prefers-reduced-motion matches", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }))
    );

    expect(triggerConfetti("workout_completed")).toBe(false);
    expect(confettiMock).not.toHaveBeenCalled();

    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }))
    );
    expect(triggerConfetti("workout_completed")).toBe(true);
    expect(confettiMock).toHaveBeenCalledTimes(1);
  });

  it("renders /styleguide route interactively", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ status: "ok" }), { status: 200 }))
    );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider clientOverride={null}>
          <MemoryRouter initialEntries={["/styleguide"]}>
            <App />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    );

    expect(
      await screen.findByRole("heading", { name: "getLifted UI Styleguide" })
    ).toBeTruthy();
  });
});
