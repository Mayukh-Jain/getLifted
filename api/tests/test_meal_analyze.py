"""Tests for POST /api/v1/meals/analyze, EXIF stripping, matching, retry, and rate limiting."""

from datetime import datetime, timedelta, timezone
import io
import json
import re
import uuid

from fastapi.testclient import TestClient
import httpx
from jose import jwt
from PIL import Image
import pytest

from app.clients.storage import FakeStorageClient
from app.clients.vision import (
    FakeVisionClient,
    GeminiVisionClient,
    VisionDishEstimate,
    VisionInvalidOutputError,
    parse_vision_json,
)
from app.config import Settings, get_settings
from app.main import create_app
from app.repositories.meal import FoodCatalogItem
from app.routes.meals import get_meal_repo, get_storage_client, get_vision_client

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


def _make_jpeg_with_exif(width: int = 2400, height: int = 1600) -> bytes:
    img = Image.new("RGB", (width, height), color=(200, 120, 60))
    exif = Image.Exif()
    exif[0x010F] = "TestCamera"  # Make
    exif[0x0110] = "ModelX"  # Model
    exif[0x0112] = 1  # Orientation
    exif[0x8825] = {1: "N", 3: "E"}  # GPSInfo IFD
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


class FakeMealRepository:
    """In-memory foods catalog repository."""

    def __init__(self, foods: list[FoodCatalogItem]) -> None:
        self._foods = foods
        self.cleared: list[str] = []

    def clear_photo(self, user_id: uuid.UUID, path: str) -> None:
        assert path.startswith(f"{user_id}/")
        self.cleared.append(path)

    def list_foods(self) -> list[FoodCatalogItem]:
        return list(self._foods)

    def search_foods(self, query: str, limit: int = 20) -> list[FoodCatalogItem]:
        q = query.strip().casefold()
        return [f for f in self._foods if not q or q in f.name.casefold()][:limit]


def _sample_foods() -> list[FoodCatalogItem]:
    return [
        FoodCatalogItem(
            id=uuid.UUID("10000000-0000-0000-0000-000000000001"),
            name="Roti (Whole Wheat)",
            serving="1 medium (35 g)",
            kcal=105,
            protein_g=3.4,
            carbs_g=20.5,
            fat_g=1.2,
        ),
        FoodCatalogItem(
            id=uuid.UUID("10000000-0000-0000-0000-000000000002"),
            name="Dal (Cooked Toor/Yellow Dal)",
            serving="1 katori (150 g)",
            kcal=155,
            protein_g=8.5,
            carbs_g=24.0,
            fat_g=2.5,
        ),
        FoodCatalogItem(
            id=uuid.UUID("10000000-0000-0000-0000-000000000003"),
            name="Paneer Bhurji",
            serving="100 g",
            kcal=280,
            protein_g=17.0,
            carbs_g=5.5,
            fat_g=21.5,
        ),
    ]


def _build_test_client(
    vision_client: object,
    daily_limit: int = 20,
) -> tuple[TestClient, FakeStorageClient]:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_jwt_audience="authenticated",
        meal_analyze_daily_limit=daily_limit,
    )
    app = create_app(settings)
    storage = FakeStorageClient()
    meal_repo = FakeMealRepository(_sample_foods())

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_vision_client] = lambda: vision_client
    app.dependency_overrides[get_storage_client] = lambda: storage
    app.dependency_overrides[get_meal_repo] = lambda: meal_repo
    return TestClient(app), storage


def test_rejects_missing_auth_oversize_wrong_type_and_long_description() -> None:
    """Rejects unauthenticated, >6MB, wrong-type, corrupt, and >300 char uploads."""
    client, _ = _build_test_client(FakeVisionClient())
    valid_jpeg = _make_jpeg_with_exif(400, 300)

    # Unauthenticated
    no_auth = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("meal.jpg", valid_jpeg, "image/jpeg")},
    )
    assert no_auth.status_code == 401

    headers = {"Authorization": f"Bearer {_make_token(uuid.uuid4())}"}

    # Oversize (> 6 MB)
    oversize_bytes = b"a" * (6 * 1024 * 1024 + 10)
    oversize_res = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("big.jpg", oversize_bytes, "image/jpeg")},
        headers=headers,
    )
    assert oversize_res.status_code == 413
    assert oversize_res.json()["error"]["code"] == "file_too_large"

    # Wrong MIME type
    pdf_res = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("doc.pdf", b"%PDF-1.4", "application/pdf")},
        headers=headers,
    )
    assert pdf_res.status_code == 422
    assert pdf_res.json()["error"]["code"] == "unsupported_media_type"

    # Corrupt bytes masquerading as JPEG
    corrupt_res = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("fake.jpg", b"not-a-real-jpeg", "image/jpeg")},
        headers=headers,
    )
    assert corrupt_res.status_code == 422
    assert corrupt_res.json()["error"]["code"] == "invalid_image"

    # Description > 300 chars
    long_desc = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("meal.jpg", valid_jpeg, "image/jpeg")},
        data={"description": "x" * 301},
        headers=headers,
    )
    assert long_desc.status_code == 422


def test_analysis_without_storage() -> None:
    client, storage = _build_test_client(FakeVisionClient())
    result = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("photo.jpg", _make_jpeg_with_exif(300, 200), "image/jpeg")},
        headers={"Authorization": f"Bearer {_make_token(uuid.uuid4())}"},
    )
    assert result.status_code == 200
    assert result.json()["photo_path"] is None
    assert result.json()["photo_url"] is None
    assert not storage.objects


def test_strips_exif_downscales_and_stores_private_jpg() -> None:
    """Uploaded image is downscaled to <=1280px, stripped of EXIF, and saved as {user_id}/{uuid}.jpg."""
    user_id = uuid.uuid4()
    headers = {"Authorization": f"Bearer {_make_token(user_id)}"}
    client, storage = _build_test_client(FakeVisionClient())

    source_bytes = _make_jpeg_with_exif(2400, 1600)
    with Image.open(io.BytesIO(source_bytes)) as src_img:
        assert len(src_img.getexif()) > 0

    res = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("photo.jpg", source_bytes, "image/jpeg")},
        data={"description": "2 rotis and dal", "store_photo": "true"},
        headers=headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["estimate"] is True
    assert re.match(rf"^{user_id}/[0-9a-f-]+\.jpg$", body["photo_path"])

    stored_bytes = storage.objects[body["photo_path"]]
    with Image.open(io.BytesIO(stored_bytes)) as clean_img:
        assert clean_img.format == "JPEG"
        assert max(clean_img.size) == 1280
        assert clean_img.size == (1280, 853)
        assert len(clean_img.getexif()) == 0
        assert "exif" not in clean_img.info


def test_matched_fuzzy_and_unmatched_dishes_compute_foods_nutrition() -> None:
    """Exact and fuzzy matches compute nutrition from foods; unmatched dishes set matched=false."""
    fake_vision = FakeVisionClient(
        responses=[
            [
                VisionDishEstimate(name="Roti (Whole Wheat)", estimated_servings=2.0),
                VisionDishEstimate(name="Paner Bhurji", estimated_servings=1.5),
                VisionDishEstimate(name="Mystery Space Smoothie", estimated_servings=1.0),
            ]
        ]
    )
    client, _ = _build_test_client(fake_vision)
    headers = {"Authorization": f"Bearer {_make_token(uuid.uuid4())}"}

    res = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("meal.jpg", _make_jpeg_with_exif(800, 600), "image/jpeg")},
        data={"description": "lunch"},
        headers=headers,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["estimate"] is True
    assert len(data["items"]) == 3

    roti, paneer, unknown = data["items"]
    assert roti["matched"] is True
    assert roti["food_id"] == "10000000-0000-0000-0000-000000000001"
    assert roti["kcal"] == 210

    assert paneer["matched"] is True
    assert paneer["food_id"] == "10000000-0000-0000-0000-000000000003"
    assert paneer["kcal"] == 420

    assert unknown["matched"] is False
    assert unknown["food_id"] is None
    assert unknown["kcal"] is None
    assert unknown["protein_g"] is None

    assert data["total_kcal"] == 630


def test_invalid_vision_json_retries_once_then_returns_502() -> None:
    """Invalid vision JSON retries once; a second failure returns HTTP 502."""

    class FlakyOnceVision:
        def __init__(self) -> None:
            self.calls = 0

        def analyze(self, image_bytes: bytes, description: str) -> list[VisionDishEstimate]:
            _ = (image_bytes, description)
            self.calls += 1
            if self.calls == 1:
                raise VisionInvalidOutputError("bad json")
            return [VisionDishEstimate(name="Roti", estimated_servings=2.0)]

    flaky = FlakyOnceVision()
    client_ok, _ = _build_test_client(flaky)
    headers = {"Authorization": f"Bearer {_make_token(uuid.uuid4())}"}

    ok_res = client_ok.post(
        "/api/v1/meals/analyze",
        files={"image": ("meal.jpg", _make_jpeg_with_exif(600, 400), "image/jpeg")},
        headers=headers,
    )
    assert ok_res.status_code == 200
    assert flaky.calls == 2

    class AlwaysInvalidVision:
        def __init__(self) -> None:
            self.calls = 0

        def analyze(self, image_bytes: bytes, description: str) -> list[VisionDishEstimate]:
            _ = (image_bytes, description)
            self.calls += 1
            raise VisionInvalidOutputError("still invalid")

    always_bad = AlwaysInvalidVision()
    client_502, _ = _build_test_client(always_bad)

    bad_res = client_502.post(
        "/api/v1/meals/analyze",
        files={"image": ("meal.jpg", _make_jpeg_with_exif(600, 400), "image/jpeg")},
        headers=headers,
    )
    assert bad_res.status_code == 502
    assert always_bad.calls == 2
    assert bad_res.json()["error"]["code"] == "vision_invalid_output"
    assert isinstance(bad_res.json()["error"]["message"], str)


def test_rate_limit_returns_429_per_user() -> None:
    """Exceeding daily limit returns 429 for that user without blocking others."""
    client, _ = _build_test_client(FakeVisionClient(), daily_limit=2)
    user_a = _make_token(uuid.uuid4())
    user_b = _make_token(uuid.uuid4())
    img = _make_jpeg_with_exif(500, 500)

    for _ in range(2):
        res = client.post(
            "/api/v1/meals/analyze",
            files={"image": ("meal.jpg", img, "image/jpeg")},
            headers={"Authorization": f"Bearer {user_a}"},
        )
        assert res.status_code == 200

    limited = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("meal.jpg", img, "image/jpeg")},
        headers={"Authorization": f"Bearer {user_a}"},
    )
    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "rate_limit_exceeded"

    other_user = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("meal.jpg", img, "image/jpeg")},
        headers={"Authorization": f"Bearer {user_b}"},
    )
    assert other_user.status_code == 200


def test_gemini_vision_client_parses_strict_json_and_rejects_bad_json() -> None:
    """GeminiVisionClient validates strict JSON responses via Pydantic."""
    assert len(parse_vision_json('[{"name": "Dal", "estimated_servings": 1.5}]')) == 1

    with pytest.raises(VisionInvalidOutputError):
        parse_vision_json("```json\n[]\n```")

    def _handler(request: httpx.Request) -> httpx.Response:
        assert request.url.params["key"] == "dummy-test-key"
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        [{"name": "Roti (Whole Wheat)", "estimated_servings": 2}]
                                    )
                                }
                            ]
                        }
                    }
                ]
            },
        )

    mock_http = httpx.Client(transport=httpx.MockTransport(_handler))
    gemini = GeminiVisionClient(api_key="dummy-test-key", http_client=mock_http)
    estimates = gemini.analyze(_make_jpeg_with_exif(300, 300), "2 rotis")
    assert estimates[0].name == "Roti (Whole Wheat)"
    assert estimates[0].estimated_servings == 2.0


def test_erase_only_one_owned_photo() -> None:
    client, storage = _build_test_client(FakeVisionClient())
    owner = uuid.uuid4()
    headers = {"Authorization": f"Bearer {_make_token(owner)}"}
    first = f"{owner}/first.jpg"
    second = f"{owner}/second.jpg"
    other = f"{uuid.uuid4()}/other.jpg"
    storage.objects.update({first: b"1", second: b"2", other: b"3"})
    url = "/api/v1/meals/photo"
    assert client.delete(url, params={"path": other}, headers=headers).status_code == 403
    assert client.delete(url, params={"path": first}, headers=headers).status_code == 204
    assert storage.objects == {second: b"2", other: b"3"}
