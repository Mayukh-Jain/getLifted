import { LibraryPage } from "./pages/LibraryPage";
import { ProgressPage } from "./pages/ProgressPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SetupPage } from "./pages/SetupPage";
import { LogPage } from "./pages/LogPage";
import { EatPage } from "./pages/EatPage";
import { PlanPage } from "./pages/PlanPage";
import { lazy, Suspense } from "react";
import { RecoveryPage } from "./components/AccountTools";
import { MotionConfig } from "framer-motion";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { RequireProfileRoute, SetupRouteGuard } from "./components/RouteGuards";

const HomePage = lazy(() => import("./pages/HomePage").then(module => ({default: module.HomePage})));
const PrivacyPage = lazy(() => import("./pages/PrivacyPage").then(module => ({default: module.PrivacyPage})));
const StyleguidePage = lazy(() => import("./pages/StyleguidePage").then(module => ({default: module.StyleguidePage})));

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <Suspense fallback={<div role="status" className="mx-auto mt-8 max-w-lg rounded-3xl bg-white p-8 font-bold">Loading…</div>}>
      <Routes>
        <Route element={<AppShell />}>

          <Route element={<SetupRouteGuard />}>
            <Route path="/setup" element={<SetupPage />} />
          </Route>
          <Route element={<RequireProfileRoute />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/exercises" element={<LibraryPage />} />
            <Route path="/plan" element={<PlanPage />} />
            <Route path="/progress" element={<ProgressPage />} />
            <Route path="/eat" element={<EatPage />} />
            <Route path="/log" element={<LogPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          <Route path="/recover" element={<RecoveryPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/styleguide" element={<StyleguidePage />} />
          <Route path="*" element={<Navigate to="/plan" replace />} />
        </Route>
      </Routes>
      </Suspense>
    </MotionConfig>
  );
}

export default App;
