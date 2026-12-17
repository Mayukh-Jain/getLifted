import {useOutbox} from "../hooks/useOutbox";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../lib/authContext";
import { TabBar } from "../ui";
import { useSyncExternalStore } from "react";

function subscribe(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

export function AppShell() {
  const { session, signOut } = useAuth();
  const { pathname, search } = useLocation();
  const setup = pathname === "/setup";
  const online = useSyncExternalStore(subscribe, () => navigator.onLine);
  const outbox=useOutbox(online);
  return <div data-layout={session && !setup ? "app" : "entry"} className={`mx-auto min-h-dvh px-4 pb-32 ${pathname === "/" ? "max-w-5xl" : "max-w-2xl"}`}>
    <header className="flex items-center justify-between py-4">
      <Link to="/" className="wordmark flex min-h-11 items-center gap-2 font-display text-3xl font-extrabold tracking-tight">
        <svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36"><rect width="36" height="36" rx="12" fill="#5B3DF5"/><path d="M9 22l8-10 3 8 7-9" stroke="#D6F74A" strokeWidth="4" fill="none"/></svg>getLifted
      </Link>
      {session && (setup ? <button className="min-h-11" onClick={() => void signOut()}>Sign out</button> :
        <Link aria-label={`Settings · ${session.user.email?.slice(0, 2).toUpperCase() || "Me"}`} to="/settings" className="grid size-11 place-items-center rounded-full bg-ink font-bold text-white">
          {session.user.email?.slice(0, 2).toUpperCase() || "Me"}
        </Link>)}
    </header>
    {!online && <p role="status" className="mb-4 rounded-xl bg-coral p-3">You’re offline. Changes may be pending until you reconnect.</p>}
    {outbox.pending>0 && <p role="status">{outbox.pending} sets queued for sync.
      {outbox.failed && <button className="min-h-11 px-3" onClick={outbox.retry}>Retry sync</button>}</p>}
    <main className="screen" key={pathname === "/log" ? pathname + search : pathname} data-page={pathname}><Outlet /></main>
    <footer className="mt-5 text-center"><Link className="inline-block p-3 text-sm font-bold" to="/privacy">Privacy</Link></footer>
    {session && !setup && <TabBar fixed />}
  </div>;
}
