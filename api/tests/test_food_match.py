from unittest.mock import patch
from uuid import uuid4

import httpx
import pytest

from app.config import Settings
from app.errors import AppError
from app.services.food_match import suggest_foods
from app.services.rate_limit import InMemoryDailyRateLimiter


def test_direct_estimate() -> None:
    raw = '[{"name":"Jamun cheesecake","serving":"1 slice","kcal":350,"protein_g":6,"carbs_g":41,"fat_g":18}]'
    with patch("app.services.food_match.httpx.post") as post:
        post.return_value = httpx.Response(
            200, request=httpx.Request("POST", "https://example.org"),
            json={"candidates": [{"content": {"parts": [{"text": raw}]}}]},
        )
        results = suggest_foods("jamun cheesecake", Settings(gemini_api_key="test"),
                                InMemoryDailyRateLimiter(), uuid4())
        assert results[0].name == "Jamun cheesecake"
        assert results[0].kcal == 350
        assert post.call_args.kwargs["json"]["contents"][0]["parts"] == [{"text": "jamun cheesecake"}]


def test_invalid_estimate_and_timeout() -> None:
    with patch("app.services.food_match.httpx.post") as post:
        post.side_effect = [
            httpx.Response(200, request=httpx.Request("POST", "https://example.org"),
                           json={"candidates": [{"content": {"parts": [{"text": "[0]"}]}}]}),
            httpx.TimeoutException("timeout"),
        ]
        for status in (502, 504):
            with pytest.raises(AppError) as error:
                suggest_foods("chana", Settings(gemini_api_key="test"), InMemoryDailyRateLimiter(), uuid4())
            assert error.value.status_code == status


def test_no_key() -> None:
    with pytest.raises(AppError, match="unavailable"):
        suggest_foods("chana", Settings(gemini_api_key=""), InMemoryDailyRateLimiter(), uuid4())


def test_unavailable_food_model() -> None:
    with patch("app.services.food_match.httpx.post", return_value=httpx.Response(404)):
        with pytest.raises(AppError) as error:
            suggest_foods("milk", Settings(gemini_api_key="test"), InMemoryDailyRateLimiter(), uuid4())
    assert error.value.status_code == 503
    assert error.value.code == "food_model_unavailable"


def test_busy_model_retries_then_uses_backup_once_per_search() -> None:
    settings = Settings(gemini_api_key="test", gemini_food_model="primary",
                        gemini_food_fallback_model="backup")
    ok = httpx.Response(200, request=httpx.Request("POST", "https://example.org"),
                        json={"candidates": [{"content": {"parts": [{"text": "[]"}]}}]})
    with patch("app.services.food_match.httpx.post") as post, patch("app.services.food_match.time.sleep") as sleep:
        post.side_effect = [httpx.Response(503), httpx.Response(503), ok]
        assert suggest_foods("milk", settings, InMemoryDailyRateLimiter(1), uuid4()) == []
        assert [call.args[0].split("/")[-1] for call in post.call_args_list] == [
            "primary:generateContent", "primary:generateContent", "backup:generateContent",
        ]
        assert sleep.call_count == 2


@pytest.mark.parametrize("retry_after, attempts", [(None, 3), ("60", 1)])
def test_outage_returns_temporary_error(retry_after: str | None, attempts: int) -> None:
    headers = {"Retry-After": retry_after} if retry_after else {}
    with patch("app.services.food_match.httpx.post") as post, patch("app.services.food_match.time.sleep"):
        post.return_value = httpx.Response(503, headers=headers)
        with pytest.raises(AppError) as error:
            suggest_foods("milk", Settings(gemini_api_key="test", gemini_food_model="primary",
                          gemini_food_fallback_model="backup"), InMemoryDailyRateLimiter(), uuid4())
        assert post.call_count == attempts
        assert error.value.status_code == 503
        assert error.value.code == "food_search_busy"
