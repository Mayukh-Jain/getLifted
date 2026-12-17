"""Tests for /api/v1/targets, /recommendations/meals, /alternatives, and /meals CRUD."""

from datetime import date, datetime, timedelta, timezone
import uuid

from fastapi.testclient import TestClient
from jose import jwt
import pytest

from app.config import Settings, get_settings
from app.db.models import DietType
from app.main import create_app
from app.repositories.meal import FoodCatalogItem
from app.routes.meals import get_meal_repo
from app.schemas.meal import MealLogResponse, MealLogSavedItem, MealSlot
from app.schemas.profile import TargetsResponse

TEST_JWT_SECRET = "test-supabase-jwt-secret-with-sufficient-length"


def _make_token(user_id: uuid.UUID) -> str:
    now = datetime.now(timezone.utc)
    return str(
        jwt.encode(
            {
                "sub": str(user_id),
                "aud": "authenticated",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(hours=1)).timestamp()),
            },
            TEST_JWT_SECRET,
            algorithm="HS256",
        )
    )


def _sample_foods() -> list[FoodCatalogItem]:
    return [
        FoodCatalogItem(uuid.uuid4(), "Oats (Rolled Oats Dry)", "40 g", 152, 5.4, 27.0, 2.7, ("veg", "any")),
        FoodCatalogItem(uuid.uuid4(), "Moong Dal Chilla", "1 medium (70 g)", 150, 8.5, 19.5, 4.0, ("veg", "any")),
        FoodCatalogItem(uuid.uuid4(), "Moong Dal (Cooked)", "1 katori (150 g)", 140, 9.0, 22.0, 1.5, ("veg", "any")),
        FoodCatalogItem(uuid.uuid4(), "Roti (Whole Wheat)", "1 medium (35 g)", 105, 3.4, 20.5, 1.2, ("veg", "any")),
        FoodCatalogItem(uuid.uuid4(), "Rice (Steamed White Rice)", "1 katori (150 g)", 195, 4.0, 42.5, 0.4, ("veg", "any")),
        FoodCatalogItem(uuid.uuid4(), "Paneer (Raw/Cottage Cheese)", "100 g", 265, 18.3, 3.5, 20.8, ("veg", "any")),
        FoodCatalogItem(uuid.uuid4(), "Low-Fat Curd", "1 katori (150 g)", 72, 5.8, 7.2, 2.2, ("veg", "any")),
        FoodCatalogItem(uuid.uuid4(), "Banana", "1 medium (118 g)", 105, 1.3, 27.0, 0.4, ("veg", "any")),
        FoodCatalogItem(uuid.uuid4(), "Eggs (Boiled Whole Eggs)", "2 large (100 g)", 155, 12.6, 1.1, 10.6, ("egg", "any")),
        FoodCatalogItem(uuid.uuid4(), "Chicken Breast (Grilled)", "100 g cooked", 165, 31.0, 0.0, 3.6, ("any",)),
    ]


class FakeMealCrudRepository:
    """In-memory user-scoped repository for targets, foods, and meal logs."""

    def __init__(self, foods: list[FoodCatalogItem]) -> None:
        self._foods = foods
        self.targets_by_user: dict[uuid.UUID, TargetsResponse] = {}
        self.diets_by_user: dict[uuid.UUID, DietType] = {}
        self.meals: list[MealLogResponse] = []

    def list_foods(self) -> list[FoodCatalogItem]:
        return list(self._foods)

    def search_foods(self, query: str, limit: int = 20) -> list[FoodCatalogItem]:
        q = query.strip().casefold()
        matches = [f for f in self._foods if not q or q in f.name.casefold()]
        return matches[:limit]

    def get_foods_by_ids(self, food_ids: list[uuid.UUID]) -> dict[uuid.UUID, FoodCatalogItem]:
        wanted = set(food_ids)
        return {item.id: item for item in self._foods if item.id in wanted}

    def get_user_targets(self, user_id: uuid.UUID) -> TargetsResponse | None:
        return self.targets_by_user.get(user_id)

    def get_user_diet(self, user_id: uuid.UUID) -> DietType | None:
        return self.diets_by_user.get(user_id)

    def list_meals(self, user_id: uuid.UUID, target_date: date) -> list[MealLogResponse]:
        return [
            meal
            for meal in self.meals
            if meal.user_id == user_id and meal.date == target_date
        ]

    def create_meal(
        self,
        user_id: uuid.UUID,
        target_date: date,
        slot: MealSlot,
        photo_path: str | None,
        description: str,
        items: list[MealLogSavedItem],
        kcal: int,
        protein_g: float,
        carbs_g: float,
        fat_g: float,
        confirmed: bool,
        replace_id: uuid.UUID | None = None,
    ) -> MealLogResponse | None:
        if replace_id and not self.delete_meal(user_id, replace_id):
            return None
        meal = MealLogResponse(
            id=replace_id or uuid.uuid4(),
            user_id=user_id,
            date=target_date,
            slot=slot,
            photo_path=photo_path,
            description=description,
            items=items,
            kcal=kcal,
            protein_g=protein_g,
            carbs_g=carbs_g,
            fat_g=fat_g,
            confirmed=confirmed,
            created_at=datetime.now(timezone.utc),
        )
        self.meals.append(meal)
        return meal

    def delete_meal(self, user_id: uuid.UUID, meal_id: uuid.UUID) -> bool:
        for idx, meal in enumerate(self.meals):
            if meal.id == meal_id and meal.user_id == user_id:
                self.meals.pop(idx)
                return True
        return False


@pytest.fixture()
def meal_env() -> tuple[TestClient, FakeMealCrudRepository, uuid.UUID]:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_jwt_audience="authenticated",
    )
    app = create_app(settings)
    repo = FakeMealCrudRepository(_sample_foods())
    user_id = uuid.uuid4()
    repo.targets_by_user[user_id] = TargetsResponse(
        user_id=user_id,
        kcal=2000,
        protein_g=130.0,
        carbs_g=240.0,
        fat_g=55.0,
        updated_at=datetime.now(timezone.utc),
    )
    repo.diets_by_user[user_id] = DietType.VEG

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_meal_repo] = lambda: repo
    return TestClient(app), repo, user_id


def test_targets_recommendations_and_alternatives_respect_diet(
    meal_env: tuple[TestClient, FakeMealCrudRepository, uuid.UUID],
) -> None:
    """GET /targets, /recommendations/meals, and /alternatives respect diet filters."""
    client, repo, user_id = meal_env
    headers = {"Authorization": f"Bearer {_make_token(user_id)}"}

    assert client.get("/api/v1/targets").status_code == 401
    t_res = client.get("/api/v1/targets", headers=headers)
    assert t_res.status_code == 200
    assert t_res.json()["kcal"] == 2000

    veg_rec = client.get("/api/v1/recommendations/meals?diet=veg", headers=headers)
    assert veg_rec.status_code == 200
    veg_meals = veg_rec.json()
    assert [m["slot"] for m in veg_meals] == ["breakfast", "lunch", "snack", "dinner"]
    veg_names = {item["name"] for m in veg_meals for item in m["items"]}
    assert "Chicken Breast (Grilled)" not in veg_names
    assert "Eggs (Boiled Whole Eggs)" not in veg_names

    any_rec = client.get("/api/v1/recommendations/meals?diet=any", headers=headers)
    assert any_rec.status_code == 200
    any_names = {item["name"] for m in any_rec.json() for item in m["items"]}
    assert any_names != veg_names

    alt_res = client.get(
        "/api/v1/recommendations/meals/alternatives?slot=breakfast&diet=veg",
        headers=headers,
    )
    assert alt_res.status_code == 200
    alts = alt_res.json()
    assert len(alts) > 0
    assert all("veg" in a["diet_tags"] for a in alts)
    assert len(repo.list_foods()) == 10

    search_res = client.get("/api/v1/foods?q=paneer", headers=headers)
    assert search_res.status_code == 200
    assert len(search_res.json()) == 1
    assert search_res.json()[0]["name"] == "Paneer (Raw/Cottage Cheese)"


def test_create_list_and_delete_meals_compute_from_foods_and_isolate_users(
    meal_env: tuple[TestClient, FakeMealCrudRepository, uuid.UUID],
) -> None:
    """POST /meals computes nutrition from foods table; DELETE undoes; user B cannot delete user A's meal."""
    client, repo, user_a = meal_env
    user_b = uuid.uuid4()
    headers_a = {"Authorization": f"Bearer {_make_token(user_a)}"}
    headers_b = {"Authorization": f"Bearer {_make_token(user_b)}"}

    roti = next(f for f in repo.list_foods() if "Roti" in f.name)
    today_iso = datetime.now(timezone.utc).date().isoformat()

    create_res = client.post(
        "/api/v1/meals",
        json={
            "date": today_iso,
            "slot": "lunch",
            "items": [{"food_id": str(roti.id), "servings": 2.0}],
            "description": "2 rotis",
        },
        headers=headers_a,
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["kcal"] == 210
    assert created["protein_g"] == 6.8

    list_a = client.get(f"/api/v1/meals?date={today_iso}", headers=headers_a)
    assert list_a.status_code == 200
    assert len(list_a.json()) == 1

    replacement = {
        "date": today_iso,
        "slot": "lunch",
        "items": [{"food_id": str(roti.id), "servings": 1.0}],
        "description": "1 roti",
    }
    url = f"/api/v1/meals/{created['id']}"
    assert client.put(url, json=replacement, headers=headers_b).status_code == 404
    assert repo.meals[0].kcal == 210
    changed = client.put(url, json=replacement, headers=headers_a)
    assert changed.status_code == 200
    assert changed.json()["id"] == created["id"]
    assert changed.json()["kcal"] == 105
    assert len(repo.meals) == 1

    # User B cannot see or delete User A's meal
    assert client.get(f"/api/v1/meals?date={today_iso}", headers=headers_b).json() == []
    assert client.delete(f"/api/v1/meals/{created['id']}", headers=headers_b).status_code == 404

    del_res = client.delete(f"/api/v1/meals/{created['id']}", headers=headers_a)
    assert del_res.status_code == 204
    assert client.get(f"/api/v1/meals?date={today_iso}", headers=headers_a).json() == []


def test_save_estimate_without_catalog(
    meal_env: tuple[TestClient, FakeMealCrudRepository, uuid.UUID],
) -> None:
    client, _, user = meal_env
    headers = {"Authorization": f"Bearer {_make_token(user)}"}
    estimate = dict(name="Gulab jamun cheesecake", serving="1 slice", kcal=350,
                    protein_g=6, carbs_g=41, fat_g=18)
    item = {"estimate": estimate, "servings": 1.5}
    payload = {"slot": "lunch", "items": [item]}
    url = "/api/v1/meals"
    assert client.post(url, headers=headers, json=payload).status_code == 422
    saved = client.post(url, headers=headers, json={**payload, "confirmed": True})
    assert saved.is_success, saved.text
    assert saved.json()["kcal"] == 525
    assert saved.json()["protein_g"] == 9
    logged = client.get(url, headers=headers, params={"date": saved.json()["date"]}).json()
    assert logged[0]["items"][0]["estimate"] == estimate
    assert logged[0]["items"][0]["food_id"] is None
    for bad in [
        {**item, "food_id": str(uuid.uuid4())},
        {**item, "estimate": {**estimate, "fat_g": -1}},
        {"servings": 1},
    ]:
        response = client.post(url, headers=headers, json={**payload, "confirmed": True, "items": [bad]})
        assert response.status_code == 422
