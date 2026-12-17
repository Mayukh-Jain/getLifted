"""FastAPI application entrypoint."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.config import Settings, get_settings
from app.errors import register_exception_handlers
from app.middleware import RequestSizeLimitMiddleware, SecurityHeadersMiddleware
from app.routes.account import router as account_router
from app.routes.meals import router as meals_router
from app.routes.plans import router as plans_router
from app.routes.profile import router as profile_router
from app.services.rate_limit import InMemoryDailyRateLimiter, SlidingWindowRateLimiter


class HealthResponse(BaseModel):
    """Response payload for the health check endpoint."""

    status: str


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    active_settings = settings or get_settings()

    application = FastAPI(
        title=active_settings.app_name,
        version="0.1.0",
        description="getLifted API for personalized workout plans, nutrition targets, and meal logging.",
    )
    application.add_middleware(
        RequestSizeLimitMiddleware,
        json_max_bytes=active_settings.json_max_bytes,
        multipart_max_bytes=active_settings.multipart_max_bytes,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )
    application.add_middleware(
        SecurityHeadersMiddleware,
        enable_hsts=active_settings.environment.lower() == "production",
    )
    register_exception_handlers(application)
    application.state.meal_rate_limiter = InMemoryDailyRateLimiter(
        daily_limit=active_settings.meal_analyze_daily_limit
    )
    application.state.auth_rate_limiter = SlidingWindowRateLimiter(
        max_requests=active_settings.auth_rate_limit_per_minute,
        window_seconds=60,
    )

    @application.get("/health", response_model=HealthResponse, tags=["health"])
    def health() -> HealthResponse:
        """Report service readiness."""
        return HealthResponse(status="ok")

    application.include_router(profile_router)
    application.include_router(plans_router)
    application.include_router(meals_router)
    application.include_router(account_router)
    return application


app = create_app()
