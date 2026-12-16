"""Per-user daily and sliding-window rate limiting helpers."""

from collections import defaultdict, deque
from datetime import date, datetime, timezone
import threading
import time
from typing import Protocol
import uuid

from fastapi import status

from app.errors import AppError


class DailyRateLimiter(Protocol):
    """Rate limiter interface enforcing N requests per user per day."""

    def check_and_consume(self, user_id: uuid.UUID, day: date | None = None) -> None:
        """Consume one request token for user_id on day, or raise 429 AppError."""


class InMemoryDailyRateLimiter:
    """Thread-safe in-memory daily counter per user."""

    def __init__(self, daily_limit: int = 20) -> None:
        self._daily_limit = daily_limit
        self._counts: dict[tuple[uuid.UUID, date], int] = defaultdict(int)
        self._lock = threading.Lock()

    def check_and_consume(self, user_id: uuid.UUID, day: date | None = None) -> None:
        target_day = day or datetime.now(timezone.utc).date()
        key = (user_id, target_day)
        with self._lock:
            current = self._counts[key]
            if current >= self._daily_limit:
                raise AppError(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    code="rate_limit_exceeded",
                    message=(
                        f"Daily limit of {self._daily_limit} meal analyses reached. "
                        "Please try again tomorrow."
                    ),
                )
            self._counts[key] = current + 1


class SlidingWindowRateLimiter:
    """Thread-safe in-memory per-key sliding-window rate limiter."""

    def __init__(self, max_requests: int = 60, window_seconds: int = 60) -> None:
        self._max_requests = max_requests
        self._window_seconds = window_seconds
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check_and_consume(self, key: str, now: float | None = None) -> None:
        """Record an event for key within the window or raise 429 AppError."""
        ts = now if now is not None else time.monotonic()
        cutoff = ts - self._window_seconds
        with self._lock:
            bucket = self._events[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self._max_requests:
                raise AppError(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    code="rate_limit_exceeded",
                    message="Too many requests. Please slow down and try again shortly.",
                )
            bucket.append(ts)

    def clear_key(self, key: str) -> None:
        """Remove tracked timestamps for key (used during account deletion)."""
        with self._lock:
            self._events.pop(key, None)
