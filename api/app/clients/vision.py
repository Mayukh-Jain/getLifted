"""Vision model client interface, Gemini implementation, and local fake."""

import base64
import json
from typing import Protocol

import httpx
from pydantic import BaseModel, Field, TypeAdapter, ValidationError


class VisionDishEstimate(BaseModel):
    """Single dish estimate returned by the vision model."""

    name: str = Field(..., min_length=1, max_length=120)
    estimated_servings: float = Field(..., gt=0, le=20)


class VisionInvalidOutputError(Exception):
    """Raised when the vision model returns malformed JSON or invalid schema."""


class VisionUpstreamError(Exception):
    """Raised when the vision provider request fails."""


class VisionClient(Protocol):
    """Abstract interface for meal photo analysis."""

    def analyze(self, image_bytes: bytes, description: str) -> list[VisionDishEstimate]:
        """Estimate dishes and serving counts from image bytes and optional description."""


_LIST_ADAPTER = TypeAdapter(list[VisionDishEstimate])

_SYSTEM_PROMPT = (
    "You estimate food dishes and servings from a meal photo and optional note. "
    "Respond with STRICT JSON ONLY (no markdown fences, no commentary) as a JSON array "
    'of objects with exact keys: [{"name": string, "estimated_servings": number}].'
)


def parse_vision_json(raw_text: str) -> list[VisionDishEstimate]:
    """Parse and Pydantic-validate strict JSON output from a vision model."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        raise VisionInvalidOutputError("Model returned markdown code fence instead of strict JSON.")

    try:
        parsed: object = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise VisionInvalidOutputError("Vision model returned invalid JSON.") from exc

    if isinstance(parsed, dict) and "items" in parsed:
        parsed = parsed["items"]

    try:
        items = _LIST_ADAPTER.validate_python(parsed)
    except ValidationError as exc:
        raise VisionInvalidOutputError("Vision JSON did not match expected schema.") from exc

    if not items:
        raise VisionInvalidOutputError("Vision model returned no dish estimates.")
    return items


class GeminiVisionClient:
    """Google Gemini Vision client calling generateContent with strict JSON mode."""

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-2.5-flash",
        http_client: httpx.Client | None = None,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._http_client = http_client

    def analyze(self, image_bytes: bytes, description: str) -> list[VisionDishEstimate]:
        if not self._api_key:
            raise VisionUpstreamError("GEMINI_API_KEY is not configured.")

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._model}:generateContent"
        )
        user_text = (
            f"Identify the foods and estimate servings. User note: {description}"
            if description.strip()
            else "Identify the foods and estimate servings in this meal photo."
        )
        payload: dict[str, object] = {
            "systemInstruction": {"parts": [{"text": _SYSTEM_PROMPT}]},
            "contents": [
                {
                    "parts": [
                        {"text": user_text},
                        {
                            "inlineData": {
                                "mimeType": "image/jpeg",
                                "data": base64.b64encode(image_bytes).decode("ascii"),
                            }
                        },
                    ]
                }
            ],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.1,
            },
        }

        try:
            if self._http_client is not None:
                response = self._http_client.post(
                    url,
                    params={"key": self._api_key},
                    json=payload,
                    timeout=30.0,
                )
            else:
                with httpx.Client(timeout=30.0) as client:
                    response = client.post(
                        url,
                        params={"key": self._api_key},
                        json=payload,
                    )
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise VisionUpstreamError("Vision provider request failed.") from exc

        body: object = response.json()
        raw_text = _extract_gemini_text(body)
        return parse_vision_json(raw_text)


def _extract_gemini_text(body: object) -> str:
    if not isinstance(body, dict):
        raise VisionInvalidOutputError("Unexpected Gemini response envelope.")
    candidates = body.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        raise VisionInvalidOutputError("Gemini response missing candidates.")
    first = candidates[0]
    if not isinstance(first, dict):
        raise VisionInvalidOutputError("Invalid Gemini candidate.")
    content = first.get("content")
    if not isinstance(content, dict):
        raise VisionInvalidOutputError("Gemini candidate missing content.")
    parts = content.get("parts")
    if not isinstance(parts, list) or not parts:
        raise VisionInvalidOutputError("Gemini content missing parts.")
    text_val = parts[0].get("text") if isinstance(parts[0], dict) else None
    if not isinstance(text_val, str):
        raise VisionInvalidOutputError("Gemini response part missing text.")
    return text_val


class FakeVisionClient:
    """Deterministic fake vision client for tests and local development."""

    _KNOWN_HINTS: tuple[tuple[str, str, float], ...] = (
        ("roti", "Roti (Whole Wheat)", 2.0),
        ("dal", "Dal (Cooked Toor/Yellow Dal)", 1.0),
        ("rajma", "Rajma (Kidney Bean Curry)", 1.0),
        ("paneer", "Paneer (Raw/Cottage Cheese)", 1.0),
        ("curd", "Curd (Plain Dahi)", 1.0),
        ("rice", "Rice (Steamed White Rice)", 1.0),
        ("chilla", "Chilla (Besan Chilla)", 2.0),
        ("idli", "Idli (Steamed)", 1.0),
        ("dosa", "Dosa (Plain)", 1.0),
        ("poha", "Poha (Cooked Flattened Rice)", 1.0),
        ("egg", "Eggs (Boiled Whole Eggs)", 1.0),
        ("chicken", "Chicken Breast (Grilled)", 1.0),
        ("fish", "Fish (Grilled Salmon)", 1.0),
        ("oats", "Oats (Rolled Oats Dry)", 1.0),
        ("milk", "Milk (Toned Milk)", 1.0),
        ("banana", "Banana", 1.0),
    )

    def __init__(self, responses: list[list[VisionDishEstimate]] | None = None) -> None:
        self._responses = list(responses) if responses else []

    def analyze(self, image_bytes: bytes, description: str) -> list[VisionDishEstimate]:
        _ = image_bytes
        if self._responses:
            return self._responses.pop(0)

        desc_lower = description.lower()
        found: list[VisionDishEstimate] = []
        for keyword, dish_name, servings in self._KNOWN_HINTS:
            if keyword in desc_lower:
                found.append(VisionDishEstimate(name=dish_name, estimated_servings=servings))

        if found:
            return found
        return [
            VisionDishEstimate(name="Roti (Whole Wheat)", estimated_servings=2.0),
            VisionDishEstimate(name="Dal (Cooked Toor/Yellow Dal)", estimated_servings=1.0),
        ]
