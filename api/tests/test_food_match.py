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
        for _ in range(2):
            with pytest.raises(AppError, match="Gemini search failed"):
                suggest_foods("chana", Settings(gemini_api_key="test"), InMemoryDailyRateLimiter(), uuid4())


def test_no_key() -> None:
    with pytest.raises(AppError, match="unavailable"):
        suggest_foods("chana", Settings(gemini_api_key=""), InMemoryDailyRateLimiter(), uuid4())


def test_unavailable_food_model() -> None:
    with patch("app.services.food_match.httpx.post", return_value=httpx.Response(404)):
        with pytest.raises(AppError) as error:
            suggest_foods("milk", Settings(gemini_api_key="test"), InMemoryDailyRateLimiter(), uuid4())
    assert error.value.status_code == 503
    assert error.value.code == "food_model_unavailable"
