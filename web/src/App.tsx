import { MotionConfig } from "framer-motion";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { RequireProfileRoute, SetupRouteGuard } from "./components/RouteGuards";
import { EatPage } from "./pages/EatPage";
import { LogPage } from "./pages/LogPage";
import { PlanPage } from "./pages/PlanPage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { ProgressPage } from "./pages/ProgressPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SetupPage } from "./pages/SetupPage";
import { StyleguidePage } from "./pages/StyleguidePage";

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Navigate to="/plan" replace />} />
          <Route element={<SetupRouteGuard />}>
            <Route path="/setup" element={<SetupPage />} />
          </Route>
          <Route element={<RequireProfileRoute />}>
            <Route path="/plan" element={<PlanPage />} />
            <Route path="/progress" element={<ProgressPage />} />
            <Route path="/eat" element={<EatPage />} />
            <Route path="/log" element={<LogPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/styleguide" element={<StyleguidePage />} />
          <Route path="*" element={<Navigate to="/plan" replace />} />
        </Route>
      </Routes>
    </MotionConfig>
  );
}

export default App;
