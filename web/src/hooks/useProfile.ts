import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  type ProfileBundleResponse,
  type ProfileCreateRequest,
  type ProfileUpdateRequest,
} from "../api/client";
import { useAuth } from "../lib/authContext";

export function profileQueryKey(userId: string | undefined) {
  return ["profile", userId] as const;
}

export function useProfile() {
  const { api, user, accessToken } = useAuth();

  return useQuery<ProfileBundleResponse | null, ApiError>({
    queryKey: profileQueryKey(user?.id),
    enabled: Boolean(accessToken && user?.id),
    retry: (failureCount, error) => {
      if (error.status === 401 || error.status === 404) {
        return false;
      }
      return failureCount < 1;
    },
    queryFn: async () => {
      try {
        return await api.getProfile();
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          return null;
        }
        throw err;
      }
    },
  });
}

export function useCreateProfile() {
  const { api, user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation<ProfileBundleResponse, ApiError, ProfileCreateRequest>({
    mutationFn: (payload) => api.createProfile(payload),
    onSuccess: (bundle) => {
      queryClient.setQueryData(profileQueryKey(user?.id), bundle);
      queryClient.setQueryData(["plan", user?.id], bundle.plan);
      queryClient.setQueryData(["targets", user?.id], bundle.targets);
      void queryClient.invalidateQueries({ queryKey: ["progress", user?.id] });
      void queryClient.invalidateQueries({ queryKey: ["recommendations", user?.id] });
    },
  });
}

export function useUpdateProfile() {
  const { api, user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation<ProfileBundleResponse, ApiError, ProfileUpdateRequest>({
    mutationFn: (payload) => api.updateProfile(payload),
    onSuccess: (bundle) => {
      queryClient.setQueryData(profileQueryKey(user?.id), bundle);
      queryClient.setQueryData(["plan", user?.id], bundle.plan);
      queryClient.setQueryData(["targets", user?.id], bundle.targets);
      void queryClient.invalidateQueries({ queryKey: ["progress", user?.id] });
      void queryClient.invalidateQueries({ queryKey: ["recommendations", user?.id] });
    },
  });
}
