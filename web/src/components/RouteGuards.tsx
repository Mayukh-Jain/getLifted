import { Navigate, Outlet } from "react-router-dom";
import { useProfile } from "../hooks/useProfile";
import { useAuth } from "../lib/authContext";
import { Button, Card } from "../ui";

function GuardLoadingCard({ message }: { message: string }) {
  return (
    <Card variant="white" className="mt-2">
      <p className="text-sm font-bold text-ink" role="status">
        {message}
      </p>
    </Card>
  );
}

export function RequireProfileRoute() {
  const { session, loading: authLoading } = useAuth();
  const profileQuery = useProfile();

  if (authLoading) {
    return <GuardLoadingCard message="Checking your session…" />;
  }

  if (!session) {
    return <Navigate to="/setup" replace />;
  }

  if (profileQuery.isPending) {
    return <GuardLoadingCard message="Loading your profile…" />;
  }

  if (profileQuery.isError) {
    return (
      <Card variant="coral" className="mt-2">
        <h1 className="text-xl font-extrabold text-ink">Could not load your profile</h1>
        <p className="mt-2 text-sm font-semibold text-ink">
          {profileQuery.error.message}
        </p>
        <div className="mt-4">
          <Button variant="primary" onClick={() => void profileQuery.refetch()}>
            Try again
          </Button>
        </div>
      </Card>
    );
  }

  if (profileQuery.data === null) {
    return <Navigate to="/setup" replace />;
  }

  return <Outlet />;
}

export function SetupRouteGuard() {
  const { session, loading: authLoading } = useAuth();
  const profileQuery = useProfile();

  if (authLoading) {
    return <GuardLoadingCard message="Checking your session…" />;
  }

  if (!session) {
    return <Outlet />;
  }

  if (profileQuery.isPending) {
    return <GuardLoadingCard message="Loading your profile…" />;
  }

  if (profileQuery.data !== null && profileQuery.data !== undefined) {
    return <Navigate to="/plan" replace />;
  }

  return <Outlet />;
}
