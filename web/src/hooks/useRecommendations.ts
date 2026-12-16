import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ApiError,
  type DietType,
  type FoodAlternativeResponse,
  type MealSlot,
  type RecommendedMealSlotResponse,
} from "../api/client";
import { useAuth } from "../lib/authContext";

export function useRecommendations(diet?: DietType) {
  const { api, user, accessToken } = useAuth();

  return useQuery<RecommendedMealSlotResponse[], ApiError>({
    queryKey: ["recommendations", user?.id, diet ?? "default"],
    enabled: Boolean(accessToken && user?.id),
    retry: (failureCount, error) => {
      if (error.status === 401 || error.status === 404) {
        return false;
      }
      return failureCount < 1;
    },
    queryFn: async () => {
      try {
        return await api.getMealRecommendations(diet);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          return [];
        }
        throw err;
      }
    },
  });
}

export interface SwapAlternativeVariables {
  slot: MealSlot;
  diet?: DietType;
  excludeNames?: string[];
}

export function useMealAlternatives() {
  const { api } = useAuth();

  return useMutation<FoodAlternativeResponse[], ApiError, SwapAlternativeVariables>({
    mutationFn: ({ slot, diet, excludeNames }) =>
      api.getMealAlternatives(slot, diet, excludeNames),
  });
}
