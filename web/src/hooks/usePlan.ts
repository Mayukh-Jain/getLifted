import {enqueue,discard} from "./useOutbox";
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

export function useLogWorkout() {
  const { api, user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation<WorkoutLogResponse, ApiError, WorkoutLogCreateRequest>({
    networkMode:"always",
    mutationFn: async payload => {
      if(!navigator.onLine && user)return enqueue(user.id,payload);
      try{return await api.logWorkout(payload);}
      catch(error){
        if(error instanceof TypeError && user)return enqueue(user.id,payload);
        throw error;
      }
    },
    onSuccess: async saved => {
      const queryKey = ["workout-logs", user?.id];
      await queryClient.cancelQueries({queryKey});
      for (const [key] of queryClient.getQueriesData({queryKey})) {
        const [, , from, to] = key;
        if (typeof from === "string" && from !== "all" && saved.date < from) continue;
        if (typeof to === "string" && to !== "all" && saved.date > to) continue;
        queryClient.setQueryData<WorkoutLogResponse[]>(key, previous => [
          ...(previous ?? []).filter(row => row.plan_exercise_id !== saved.plan_exercise_id ||
            row.date !== saved.date || row.set_no !== saved.set_no), saved,
        ]);
      }
      void queryClient.invalidateQueries({queryKey, exact: false, refetchType:"none"});
      void queryClient.invalidateQueries({queryKey: ["progress", user?.id]});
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

export function useUndoSet() {
  const {api,user} = useAuth();
  const cache = useQueryClient();
  return useMutation({
    networkMode:"always",
    mutationFn: async (id:string) => {
      if(id.startsWith("pending-") && user)return discard(user.id,id);
      return api.undoSet(id);
    },
    onSuccess: async (_,id) => {
      const queryKey = ["workout-logs", user?.id];
      await cache.cancelQueries({queryKey});
      cache.setQueriesData<WorkoutLogResponse[]>({queryKey}, rows => rows?.filter(row => row.id !== id));
      void cache.invalidateQueries({queryKey:["progress",user?.id]});
    },
  });
}
