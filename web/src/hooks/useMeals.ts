import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  type FoodEstimate,
  type MealAnalyzeResponse,
  type MealLogCreateRequest,
  type MealLogResponse,
} from "../api/client";
import { useAuth } from "../lib/authContext";

export function useMeals(date?: string) {
  const { api, user, accessToken } = useAuth();

  return useQuery<MealLogResponse[], ApiError>({
    queryKey: ["meals", user?.id, date ?? "today"],
    enabled: Boolean(accessToken && user?.id),
    queryFn: () => api.listMeals(date),
  });
}

export interface CreateMealVariables {
  replaceId?: string;
  payload: MealLogCreateRequest;
  optimisticTotals: {
    kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    items: MealLogResponse["items"];
  };
}

interface MealMutationContext {
  previousMeals: MealLogResponse[] | undefined;
}

export function useCreateMeal(date?: string) {
  const { api, user } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ["meals", user?.id, date ?? "today"] as const;

  return useMutation<MealLogResponse, ApiError, CreateMealVariables, MealMutationContext>({
    mutationFn: ({ payload, replaceId }) => api.createMeal(payload, replaceId),
    onMutate: async ({ payload, optimisticTotals, replaceId }) => {
      await queryClient.cancelQueries({ queryKey });
      const previousMeals = queryClient.getQueryData<MealLogResponse[]>(queryKey);
      if (replaceId) return {previousMeals};
      const tempId = `optimistic-${payload.slot}-${Date.now()}`;

      const optimisticRow: MealLogResponse = {
        id: tempId,
        user_id: user?.id ?? "",
        date: payload.date ?? new Date().toISOString().slice(0, 10),
        slot: payload.slot,
        photo_path: payload.photo_path ?? null,
        description: payload.description ?? "",
        items: optimisticTotals.items,
        kcal: optimisticTotals.kcal,
        protein_g: optimisticTotals.protein_g,
        carbs_g: optimisticTotals.carbs_g,
        fat_g: optimisticTotals.fat_g,
        confirmed: true,
        created_at: new Date().toISOString(),
      };

      queryClient.setQueryData<MealLogResponse[]>(queryKey, (prev) => [
        ...(prev ?? []).filter(row => row.id !== replaceId),
        optimisticRow,
      ]);
      return { previousMeals };
    },
    onError: (_err, _vars, context) => {
      if (context) {
        queryClient.setQueryData(queryKey, context.previousMeals);
      }
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<MealLogResponse[]>(queryKey, (prev) => {
        const filtered = (prev ?? []).filter((m) => m.id !== saved.id && !m.id.startsWith("optimistic-"));
        return [...filtered, saved];
      });
      void queryClient.invalidateQueries({queryKey});
    },
  });
}

export function useDeleteMeal(date?: string) {
  const { api, user } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ["meals", user?.id, date ?? "today"] as const;

  return useMutation<void, ApiError, string, MealMutationContext>({
    mutationFn: (mealId) => api.deleteMeal(mealId),
    onMutate: async (mealId) => {
      await queryClient.cancelQueries({ queryKey });
      const previousMeals = queryClient.getQueryData<MealLogResponse[]>(queryKey);
      queryClient.setQueryData<MealLogResponse[]>(queryKey, (prev) =>
        (prev ?? []).filter((m) => m.id !== mealId)
      );
      return { previousMeals };
    },
    onError: (_err, _mealId, context) => {
      if (context) {
        queryClient.setQueryData(queryKey, context.previousMeals);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  });
}

export interface AnalyzeMealVariables {
  image: File;
  storePhoto?: boolean;
  description?: string;
}

export function useAnalyzeMeal() {
  const { api } = useAuth();

  return useMutation<MealAnalyzeResponse, ApiError, AnalyzeMealVariables>({
    mutationFn: ({ image, description, storePhoto }) => api.analyzeMeal(image, description, storePhoto),
  });
}

export function useFoodSearch(query: string) {
  const { api, user, accessToken } = useAuth();
  const trimmed = query.trim();
  const [settled, setSettled] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(trimmed), 500);
    return () => window.clearTimeout(timer);
  }, [trimmed]);

  return useQuery<FoodEstimate[], ApiError>({
    queryKey: ["foods-search", user?.id, trimmed, "gemini"],
    enabled: Boolean(accessToken && user?.id && trimmed && trimmed === settled),
    queryFn: () => api.estimateFoods(trimmed),
    retry: false,
    staleTime: (search) => search.state.data?.length ? Infinity : 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
