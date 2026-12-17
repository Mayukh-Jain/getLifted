"""Application configuration loaded from environment variables."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the getLifted FastAPI backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "getLifted API"
    vapid_subject: str = ""
    vapid_private_key: str = ""
    vapid_public_key: str = ""
    environment: str = "development"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    database_url: str = "postgresql+psycopg2://postgres:postgres@localhost:5432/getlifted"
    test_database_url: str | None = None
    supabase_url: str = ""
    supabase_jwt_secret: str = ""
    supabase_jwt_audience: str = "authenticated"
    supabase_anon_key: str = ""
    supabase_meal_bucket: str = "meal-photos"
    signed_url_ttl_seconds: int = 60
    gemini_api_key: str = ""
    gemini_food_model: str = "gemini-3.5-flash-lite"
    gemini_food_fallback_model: str = "gemini-3.1-flash-lite"
    gemini_vision_model: str = "gemini-2.5-flash"
    meal_analyze_daily_limit: int = 20
    auth_rate_limit_per_minute: int = 60
    json_max_bytes: int = 65_536
    multipart_max_bytes: int = 8_388_608

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origins into a strict allowlist (never '*')."""
        origins: list[str] = []
        for raw in self.cors_origins.split(","):
            origin = raw.strip().rstrip("/")
            if not origin or origin == "*":
                continue
            if origin.startswith("http://") or origin.startswith("https://"):
                origins.append(origin)
        return origins


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
