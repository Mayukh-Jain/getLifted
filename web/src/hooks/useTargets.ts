import { useQuery } from "@tanstack/react-query";
import { ApiError, type TargetsResponse } from "../api/client";
import { useAuth } from "../lib/authContext";

export function useTargets() {
  const { api, user, accessToken } = useAuth();

  return useQuery<TargetsResponse | null, ApiError>({
    queryKey: ["targets", user?.id],
    enabled: Boolean(accessToken && user?.id),
    retry: (failureCount, error) => {
      if (error.status === 401 || error.status === 404) {
        return false;
      }
      return failureCount < 1;
    },
    queryFn: async () => {
      try {
        return await api.getTargets();
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          return null;
        }
        throw err;
      }
    },
  });
}
