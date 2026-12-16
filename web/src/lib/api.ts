export interface HealthStatus {
  status: string;
}

const DEFAULT_API_URL = "http://localhost:8000";

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL;
  return typeof configured === "string" && configured.trim().length > 0
    ? configured.trim().replace(/\/+$/, "")
    : DEFAULT_API_URL;
}

export async function fetchHealth(): Promise<HealthStatus> {
  const response = await fetch(`${getApiBaseUrl()}/health`);
  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }
  const data: unknown = await response.json();
  if (
    typeof data === "object" &&
    data !== null &&
    "status" in data &&
    typeof (data as { status: unknown }).status === "string"
  ) {
    return { status: (data as { status: string }).status };
  }
  throw new Error("Unexpected health response format");
}
