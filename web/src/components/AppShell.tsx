import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { fetchHealth } from "../lib/api";
import { useAuth } from "../lib/authContext";
import { Button, TabBar } from "../ui";

export function AppShell() {
  const location = useLocation();
  const { session, signOut } = useAuth();

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
    retry: false,
    staleTime: 30_000,
  });

  const apiLabel = healthQuery.isPending
    ? "Checking API…"
    : healthQuery.isError
      ? "API offline"
      : `API ${healthQuery.data.status}`;

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <div className="mx-auto flex min-h-dvh w-full max-w-[390px] flex-col">
        <header className="flex items-center justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-center gap-2.5">
            <Link
              to="/plan"
              className="inline-flex min-h-[44px] items-center rounded-xl px-1 text-2xl font-extrabold tracking-tight text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              Lifted
            </Link>
            <span
              role="status"
              aria-live="polite"
              className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                healthQuery.isError
                  ? "bg-coral text-ink"
                  : healthQuery.isSuccess
                    ? "bg-lime text-ink"
                    : "bg-sky text-ink"
              }`}
            >
              {apiLabel}
            </span>
          </div>

          {session ? (
            <div className="flex items-center gap-1.5">
              <NavLink
                to="/settings"
                className={({ isActive }) =>
                  `inline-flex min-h-[44px] items-center justify-center rounded-full px-3 text-xs font-extrabold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                    isActive
                      ? "bg-violet text-white"
                      : "border-2 border-ink/20 bg-white text-ink hover:bg-sky/40"
                  }`
                }
              >
                Settings
              </NavLink>
              <Button
                variant="ghost"
                className="px-3 text-xs"
                onClick={() => void signOut()}
              >
                Sign out
              </Button>
            </div>
          ) : (
            <NavLink
              to="/setup"
              className={({ isActive }) =>
                `inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-4 text-sm font-bold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                  isActive
                    ? "bg-violet text-white"
                    : "border-2 border-ink/20 bg-white text-ink hover:bg-sky/40"
                }`
              }
            >
              Setup
            </NavLink>
          )}
        </header>

        <main className="flex flex-1 flex-col px-5 pt-2 pb-28">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="flex flex-1 flex-col"
          >
            <Outlet />
          </motion.div>
          <footer className="mt-6 flex items-center justify-center gap-4 text-xs font-bold text-ink/75">
            <Link
              to="/privacy"
              className="inline-flex min-h-[44px] items-center rounded-full px-3 hover:text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              Privacy
            </Link>
            {session ? (
              <Link
                to="/settings"
                className="inline-flex min-h-[44px] items-center rounded-full px-3 hover:text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
              >
                Settings
              </Link>
            ) : null}
          </footer>
        </main>

        <TabBar fixed />
      </div>
    </div>
  );
}
