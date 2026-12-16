import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  type PlanExerciseResponse,
  type PlanResponse,
  type ProgressResponse,
  type WeightCreateRequest,
  type WeightEntryResponse,
  type WorkoutLogCreateRequest,
  type WorkoutLogResponse,
} from "../api/client";
import { useAuth } from "../lib/authContext";

export function usePlan() {
  const { api, user, accessToken } = useAuth();

  return useQuery<PlanResponse | null, ApiError>({
    queryKey: ["plan", user?.id],
    enabled: Boolean(accessToken && user?.id),
    retry: (failureCount, error) => {
      if (error.status === 401 || error.status === 404) {
        return false;
      }
      return failureCount < 1;
    },
    queryFn: async () => {
      try {
        return await api.getCurrentPlan();
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          return null;
        }
        throw err;
      }
    },
  });
}

export function useWorkoutLogs(dateFrom?: string, dateTo?: string) {
  const { api, user, accessToken } = useAuth();

  return useQuery<WorkoutLogResponse[], ApiError>({
    queryKey: ["workout-logs", user?.id, dateFrom ?? "all", dateTo ?? "all"],
    enabled: Boolean(accessToken && user?.id),
    queryFn: () => api.listWorkoutLogs(dateFrom, dateTo),
  });
}

export function useRegeneratePlan() {
  const { api, user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation<PlanResponse, ApiError, void>({
    mutationFn: () => api.regeneratePlan(),
    onSuccess: (plan) => {
      queryClient.setQueryData(["plan", user?.id], plan);
    },
  });
}

export function useSwapExercise() {
  const { api, user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation<PlanExerciseResponse, ApiError, string>({
    mutationFn: (planExerciseId) => api.swapExercise(planExerciseId),
    onSuccess: (updatedExercise) => {
      queryClient.setQueryData<PlanResponse | null>(["plan", user?.id], (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          days: prev.days.map((day) => ({
            ...day,
            exercises: day.exercises.map((ex) =>
              ex.id === updatedExercise.id ? updatedExercise : ex
            ),
          })),
        };
      });
    },
  });
}

interface LogWorkoutContext {
  snapshots: Array<[readonly unknown[], WorkoutLogResponse[] | undefined]>;
}

export function useLogWorkout() {
  const { api, user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation<WorkoutLogResponse, ApiError, WorkoutLogCreateRequest, LogWorkoutContext>({
    mutationFn: (payload) => api.logWorkout(payload),
    onMutate: async (payload) => {
      await queryClient.cancelQueries({ queryKey: ["workout-logs", user?.id] });
      const matchingQueries = queryClient.getQueriesData<WorkoutLogResponse[]>({
        queryKey: ["workout-logs", user?.id],
      });
      const optimisticEntry: WorkoutLogResponse = {
        id: `optimistic-${payload.plan_exercise_id}-${payload.date ?? "today"}`,
        user_id: user?.id ?? "",
        plan_exercise_id: payload.plan_exercise_id,
        date: payload.date ?? new Date().toISOString().slice(0, 10),
        set_no: payload.set_no ?? 1,
        reps: payload.reps,
        weight_kg: payload.weight_kg,
        created_at: new Date().toISOString(),
      };

      for (const [key] of matchingQueries) {
        queryClient.setQueryData<WorkoutLogResponse[]>(key, (prev) => {
          const list = prev ? [...prev] : [];
          const idx = list.findIndex(
            (item) =>
              item.plan_exercise_id === optimisticEntry.plan_exercise_id &&
              item.date === optimisticEntry.date
          );
          if (idx >= 0) {
            list[idx] = optimisticEntry;
          } else {
            list.push(optimisticEntry);
          }
          return list;
        });
      }

      return { snapshots: matchingQueries };
    },
    onError: (_err, _payload, context) => {
      if (!context) return;
      for (const [key, data] of context.snapshots) {
        queryClient.setQueryData(key, data);
      }
    },
    onSuccess: (saved) => {
      const matchingQueries = queryClient.getQueriesData<WorkoutLogResponse[]>({
        queryKey: ["workout-logs", user?.id],
      });
      for (const [key] of matchingQueries) {
        queryClient.setQueryData<WorkoutLogResponse[]>(key, (prev) => {
          const list = prev ? [...prev] : [];
          const idx = list.findIndex(
            (item) =>
              item.plan_exercise_id === saved.plan_exercise_id &&
              item.date === saved.date
          );
          if (idx >= 0) {
            list[idx] = saved;
          } else {
            list.push(saved);
          }
          return list;
        });
      }
      void queryClient.invalidateQueries({ queryKey: ["progress", user?.id] });
    },
  });
}

export function useProgress() {
  const { api, user, accessToken } = useAuth();

  return useQuery<ProgressResponse, ApiError>({
    queryKey: ["progress", user?.id],
    enabled: Boolean(accessToken && user?.id),
    queryFn: () => api.getProgress(),
  });
}

export function useAddWeight() {
  const { api, user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation<WeightEntryResponse, ApiError, WeightCreateRequest>({
    mutationFn: (payload) => api.addWeight(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["progress", user?.id] });
    },
  });
}
