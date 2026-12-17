import type { components } from "./schema";

export type HealthResponse = components["schemas"]["HealthResponse"];
export type ErrorResponse = components["schemas"]["ErrorResponse"];
export type ProfileCreateRequest = components["schemas"]["ProfileCreateRequest"];
export type ProfileUpdateRequest = components["schemas"]["ProfileUpdateRequest"];
export type ProfileResponse = components["schemas"]["ProfileResponse"];
export type TargetsResponse = components["schemas"]["TargetsResponse"];
export type PlanExerciseResponse = components["schemas"]["PlanExerciseResponse"];
export type PlanDayResponse = components["schemas"]["PlanDayResponse"];
export type PlanResponse = components["schemas"]["PlanResponse"];
export type ProfileBundleResponse = components["schemas"]["ProfileBundleResponse"];
export type WorkoutLogCreateRequest = components["schemas"]["WorkoutLogCreateRequest"];
export type WorkoutLogResponse = components["schemas"]["WorkoutLogResponse"];
export type WeightCreateRequest = components["schemas"]["WeightCreateRequest"];
export type WeightEntryResponse = components["schemas"]["WeightEntryResponse"];
export type ExerciseLastWeightResponse = components["schemas"]["ExerciseLastWeightResponse"];
export type SignedPhotoUrlResponse = components["schemas"]["SignedPhotoUrlResponse"];
export type ProgressResponse = components["schemas"]["ProgressResponse"];
export type AnalyzedMealItem = components["schemas"]["AnalyzedMealItem"];
export type MealAnalyzeResponse = components["schemas"]["MealAnalyzeResponse"];
export type MealSlot = components["schemas"]["MealSlot"];
export type DietType = components["schemas"]["DietType"];
export type RecommendedFoodItem = components["schemas"]["RecommendedFoodItem"];
export type RecommendedMealSlotResponse = components["schemas"]["RecommendedMealSlotResponse"];
export type FoodEstimate = components["schemas"]["FoodEstimate"];
export type FoodAlternativeResponse = components["schemas"]["FoodAlternativeResponse"];
export type MealLogCreateRequest = components["schemas"]["MealLogCreateRequest"];
export type MealLogResponse = components["schemas"]["MealLogResponse"];

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_API_URL = "http://localhost:8000";

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL;
  return typeof configured === "string" && configured.trim().length > 0
    ? configured.trim().replace(/\/+$/, "")
    : DEFAULT_API_URL;
}

function isErrorEnvelope(value: unknown): value is ErrorResponse {
  if (typeof value !== "object" || value === null || !("error" in value)) {
    return false;
  }
  const err = (value as { error: unknown }).error;
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    "message" in err &&
    typeof (err as { code: unknown }).code === "string" &&
    typeof (err as { message: unknown }).message === "string"
  );
}

export type Exercise = components["schemas"]["ExerciseRecord"];
export type Adjustment = components["schemas"]["FlexRequest"];
export interface LiftedApiClient {
  reminder: (payload:components["schemas"]["Reminder"]|null)=>Promise<void>;
  exercises: () => Promise<Exercise[]>;
  flex: (payload: Adjustment) => Promise<components["schemas"]["Preview"]>;
  suggest: (id:string,date:string,effort:string)=>Promise<components["schemas"]["Target"] | null>;
  health: () => Promise<HealthResponse>;
  getProfile: () => Promise<ProfileBundleResponse>;
  createProfile: (body: ProfileCreateRequest) => Promise<ProfileBundleResponse>;
  updateProfile: (body: ProfileUpdateRequest) => Promise<ProfileBundleResponse>;
  getTargets: () => Promise<TargetsResponse>;
  getCurrentPlan: () => Promise<PlanResponse>;
  regeneratePlan: () => Promise<PlanResponse>;
  swapExercise: (planExerciseId: string) => Promise<PlanExerciseResponse>;
  undoSet: (id: string) => Promise<void>;
  logWorkout: (body: WorkoutLogCreateRequest) => Promise<WorkoutLogResponse>;
  listWorkoutLogs: (dateFrom?: string, dateTo?: string) => Promise<WorkoutLogResponse[]>;
  getProgress: () => Promise<ProgressResponse>;
  addWeight: (body: WeightCreateRequest) => Promise<WeightEntryResponse>;
  analyzeMeal: (image: File, description?: string, storePhoto?: boolean) => Promise<MealAnalyzeResponse>;
  getMealPhotoUrl: (path: string) => Promise<SignedPhotoUrlResponse>;
  estimateFoods: (query: string) => Promise<FoodEstimate[]>;
  searchFoods: (query?: string) => Promise<FoodAlternativeResponse[]>;
  listMeals: (date?: string) => Promise<MealLogResponse[]>;
  createMeal: (body: MealLogCreateRequest, replaceId?: string) => Promise<MealLogResponse>;
  deletePhoto: (path: string) => Promise<void>;
  deleteMeal: (mealId: string) => Promise<void>;
  exportRecords: () => Promise<Record<string, Record<string, unknown>[]>>;
  deleteAccount: () => Promise<void>;
  getMealRecommendations: (diet?: DietType) => Promise<RecommendedMealSlotResponse[]>;
  getMealAlternatives: (
    slot: MealSlot,
    diet?: DietType,
    excludeNames?: string[]
  ) => Promise<FoodAlternativeResponse[]>;
}

export function createApiClient(
  getAccessToken: () => string | null,
  baseUrl: string = getApiBaseUrl()
): LiftedApiClient {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    const token = getAccessToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
    });

    const text = await response.text();
    const parsed: unknown = text ? (JSON.parse(text) as unknown) : null;

    if (!response.ok) {
      if (isErrorEnvelope(parsed)) {
        throw new ApiError(response.status, parsed.error.code, parsed.error.message);
      }
      throw new ApiError(
        response.status,
        `http_${response.status}`,
        `Request failed with status ${response.status}.`
      );
    }

    return parsed as T;
  }

  return {
    reminder: body=>request("/api/v1/reminder",{method:"PUT",body:JSON.stringify(body)}),
    exercises: () => request("/api/v1/exercises"),
    flex: body => request("/api/v1/plans/flex",{method:"POST",body:JSON.stringify(body)}),
    suggest: (id,date,effort) => request("/api/v1/plan-exercises/"+encodeURIComponent(id)+"/target?"+new URLSearchParams({before:date,effort})),
    health: () => request<HealthResponse>("/health"),
    getProfile: () => request<ProfileBundleResponse>("/api/v1/profile"),
    createProfile: (body) =>
      request<ProfileBundleResponse>("/api/v1/profile", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    updateProfile: (body) =>
      request<ProfileBundleResponse>("/api/v1/profile", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    getTargets: () => request<TargetsResponse>("/api/v1/targets"),
    getCurrentPlan: () => request<PlanResponse>("/api/v1/plans/current"),
    regeneratePlan: () =>
      request<PlanResponse>("/api/v1/plans/regenerate", {
        method: "POST",
      }),
    swapExercise: (planExerciseId) =>
      request<PlanExerciseResponse>(`/api/v1/plan-exercises/${planExerciseId}/swap`, {
        method: "POST",
      }),
    undoSet: id => request<void>(`/api/v1/workout-logs/${encodeURIComponent(id)}`, {method:"DELETE"}),
    logWorkout: (body) =>
      request<WorkoutLogResponse>("/api/v1/workout-logs", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    listWorkoutLogs: (dateFrom, dateTo) => {
      const params = new URLSearchParams();
      if (dateFrom) params.set("date_from", dateFrom);
      if (dateTo) params.set("date_to", dateTo);
      const qs = params.toString();
      return request<WorkoutLogResponse[]>(
        `/api/v1/workout-logs${qs ? `?${qs}` : ""}`
      );
    },
    getProgress: () => request<ProgressResponse>("/api/v1/progress"),
    addWeight: (body) =>
      request<WeightEntryResponse>("/api/v1/weights", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    analyzeMeal: (image, description = "", storePhoto = false) => {
      const form = new FormData();
      form.append("image", image);
      form.append("store_photo", String(storePhoto));
      form.append("description", description);
      return request<MealAnalyzeResponse>("/api/v1/meals/analyze", {
        method: "POST",
        body: form,
      });
    },
    getMealPhotoUrl: (path) =>
      request<SignedPhotoUrlResponse>(
        `/api/v1/meals/photo-url?path=${encodeURIComponent(path)}`
      ),
    estimateFoods: (query) => request<FoodEstimate[]>("/api/v1/foods/estimate", {
      method: "POST", body: JSON.stringify({ query }),
    }),
    searchFoods: (query = "") => {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
      return request<FoodAlternativeResponse[]>(`/api/v1/foods${qs}`);
    },
    listMeals: (date) => {
      const query = date ? `?date=${encodeURIComponent(date)}` : "";
      return request<MealLogResponse[]>(`/api/v1/meals${query}`);
    },
    createMeal: (body, replaceId) =>
      request<MealLogResponse>(replaceId ? `/api/v1/meals/${encodeURIComponent(replaceId)}` : "/api/v1/meals", {
        method: replaceId ? "PUT" : "POST",
        body: JSON.stringify(body),
      }),
    deletePhoto: path => request<void>(`/api/v1/meals/photo?path=${encodeURIComponent(path)}`, { method:"DELETE" }),
    deleteMeal: (mealId) =>
      request<void>(`/api/v1/meals/${mealId}`, {
        method: "DELETE",
      }),
    exportRecords: () => request("/api/v1/account/export", {cache:"no-store"}),
    deleteAccount: () =>
      request<void>("/api/v1/account", {
        method: "DELETE",
      }),
    getMealRecommendations: (diet) => {
      const query = diet ? `?diet=${encodeURIComponent(diet)}` : "";
      return request<RecommendedMealSlotResponse[]>(
        `/api/v1/recommendations/meals${query}`
      );
    },
    getMealAlternatives: (slot, diet, excludeNames = []) => {
      const params = new URLSearchParams({ slot });
      if (diet) params.set("diet", diet);
      for (const name of excludeNames) {
        params.append("exclude", name);
      }
      return request<FoodAlternativeResponse[]>(
        `/api/v1/recommendations/meals/alternatives?${params.toString()}`
      );
    },
  };
}
