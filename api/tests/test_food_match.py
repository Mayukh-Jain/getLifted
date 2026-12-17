from unittest.mock import Mock, patch
from uuid import uuid4

import httpx
import pytest

from app.config import Settings
from app.errors import AppError
from app.repositories.meal import FoodCatalogItem
from app.services.food_match import suggest_foods


def test_catalog_only() -> None:
    repo = Mock()
    food = FoodCatalogItem(uuid4(), "Chickpeas", "1 cup", 260, 14, 45, 4)
    repo.list_foods.return_value = [food]
    limiter = Mock()
    user = uuid4()
    with patch("app.services.food_match.httpx.post") as post:
        post.return_value = httpx.Response(
            200, request=httpx.Request("POST", "https://example.org"),
            json={"candidates": [{"content": {"parts": [{"text": "[-1,0,0,999]"}]}}]},
        )
        result = suggest_foods(repo, "chana", Settings(gemini_api_key="test"), limiter, user)
        assert [(r.food_id, r.kcal) for r in result] == [(food.id, 260)]
        limiter.check_and_consume.assert_called_once_with(user)
        post.side_effect = httpx.TimeoutException("timeout")
        with pytest.raises(AppError, match="Gemini search failed"):
            suggest_foods(repo, "chana", Settings(gemini_api_key="test"), limiter, user)


def test_no_key() -> None:
    limiter = Mock()
    with pytest.raises(AppError, match="unavailable"):
        suggest_foods(Mock(), "chana", Settings(gemini_api_key=""), limiter, uuid4())
    limiter.check_and_consume.assert_not_called()


def test_unavailable_food_model() -> None:
    repo = Mock()
    repo.list_foods.return_value = [FoodCatalogItem(uuid4(), "Milk", "1 cup", 150, 8, 12, 8)]
    with patch("app.services.food_match.httpx.post", return_value=httpx.Response(404)):
        with pytest.raises(AppError) as error:
            suggest_foods(repo, "milk", Settings(gemini_api_key="test"), Mock(), uuid4())
    assert error.value.status_code == 503
    assert error.value.code == "food_model_unavailable"
