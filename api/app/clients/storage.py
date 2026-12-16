"""Private object storage client interface, Supabase implementation, and local fake."""

import re
from typing import Protocol
import uuid

import httpx

_SAFE_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpg|jpeg|png|webp)$")


class StorageUploadError(Exception):
    """Raised when uploading a meal photo to private storage fails."""


class StorageAccessDeniedError(Exception):
    """Raised when a user tries to access or attach another user's storage path."""


class StorageObjectNotFoundError(Exception):
    """Raised when a requested user-owned storage object does not exist."""


def validate_user_object_path(user_id: uuid.UUID, object_path: str) -> str:
    """Validate that object_path resides strictly inside {user_id}/ without traversal."""
    cleaned = object_path.strip()
    if (
        not cleaned
        or cleaned.startswith("/")
        or "\\" in cleaned
        or ".." in cleaned
        or "?" in cleaned
        or "#" in cleaned
    ):
        raise StorageAccessDeniedError("Invalid storage object path.")

    parts = cleaned.split("/")
    if len(parts) != 2:
        raise StorageAccessDeniedError("Storage path must be scoped to a single user folder.")

    owner_segment, filename = parts
    if owner_segment != str(user_id):
        raise StorageAccessDeniedError("Cannot access another user's photo path.")

    if not _SAFE_FILENAME_RE.match(filename):
        raise StorageAccessDeniedError("Invalid photo filename format.")

    return cleaned


class StorageClient(Protocol):
    """Abstract private storage client."""

    def upload(
        self,
        object_path: str,
        data: bytes,
        content_type: str,
        bearer_token: str,
    ) -> str:
        """Store object bytes at object_path and return the stored object path."""

    def create_signed_url(
        self,
        object_path: str,
        bearer_token: str,
        user_id: uuid.UUID,
        expires_in: int = 60,
    ) -> str:
        """Return a short-lived signed URL for a user-owned private object."""

    def delete_photo(self, user_id: uuid.UUID, path: str, bearer_token: str) -> None:
        """Remove exactly one validated meal photo from the owner's folder."""

    def delete_user_objects(
        self,
        user_id: uuid.UUID,
        object_paths: list[str],
        bearer_token: str,
    ) -> int:
        """Delete all stored photos belonging to user_id and return deleted count."""


class SupabaseStorageClient:
    """Interacts with a private Supabase Storage bucket using the user's JWT."""

    def __init__(
        self,
        supabase_url: str,
        bucket: str,
        anon_key: str = "",
        http_client: httpx.Client | None = None,
    ) -> None:
        self._supabase_url = supabase_url.rstrip("/")
        self._bucket = bucket
        self._anon_key = anon_key
        self._http_client = http_client

    def _headers(self, bearer_token: str, content_type: str | None = None) -> dict[str, str]:
        headers: dict[str, str] = {"Authorization": f"Bearer {bearer_token}"}
        if content_type:
            headers["Content-Type"] = content_type
        if self._anon_key:
            headers["apikey"] = self._anon_key
        return headers

    def upload(
        self,
        object_path: str,
        data: bytes,
        content_type: str,
        bearer_token: str,
    ) -> str:
        url = f"{self._supabase_url}/storage/v1/object/{self._bucket}/{object_path}"
        headers = self._headers(bearer_token, content_type=content_type)
        headers["x-upsert"] = "false"

        try:
            if self._http_client is not None:
                resp = self._http_client.post(url, content=data, headers=headers, timeout=20.0)
            else:
                with httpx.Client(timeout=20.0) as client:
                    resp = client.post(url, content=data, headers=headers)
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise StorageUploadError("Failed to upload photo to private storage.") from exc

        return object_path

    def create_signed_url(
        self,
        object_path: str,
        bearer_token: str,
        user_id: uuid.UUID,
        expires_in: int = 60,
    ) -> str:
        clean_path = validate_user_object_path(user_id, object_path)
        url = f"{self._supabase_url}/storage/v1/object/sign/{self._bucket}/{clean_path}"
        headers = self._headers(bearer_token, content_type="application/json")
        payload = {"expiresIn": max(10, min(expires_in, 300))}

        try:
            if self._http_client is not None:
                resp = self._http_client.post(url, json=payload, headers=headers, timeout=15.0)
            else:
                with httpx.Client(timeout=15.0) as client:
                    resp = client.post(url, json=payload, headers=headers)
            if resp.status_code == 404:
                raise StorageObjectNotFoundError("Photo not found.")
            if resp.status_code in (401, 403):
                raise StorageAccessDeniedError("Access denied to requested photo.")
            resp.raise_for_status()
            body = resp.json()
        except (StorageObjectNotFoundError, StorageAccessDeniedError):
            raise
        except httpx.HTTPError as exc:
            raise StorageUploadError("Failed to generate signed URL.") from exc

        signed_relative = str(body.get("signedURL") or body.get("signedUrl") or "")
        if not signed_relative:
            raise StorageUploadError("Storage service did not return a signed URL.")
        if signed_relative.startswith("http://") or signed_relative.startswith("https://"):
            return signed_relative
        return f"{self._supabase_url}/storage/v1{signed_relative}"

    def delete_photo(self, user_id: uuid.UUID, path: str, bearer_token: str) -> None:
        target = validate_user_object_path(user_id, path)
        self._delete_paths([target], bearer_token)

    def delete_user_objects(
        self,
        user_id: uuid.UUID,
        object_paths: list[str],
        bearer_token: str,
    ) -> int:
        targets: set[str] = set()
        for raw_path in object_paths:
            try:
                targets.add(validate_user_object_path(user_id, raw_path))
            except StorageAccessDeniedError:
                continue

        list_url = f"{self._supabase_url}/storage/v1/object/list/{self._bucket}"
        list_headers = self._headers(bearer_token, content_type="application/json")
        try:
            if self._http_client is not None:
                list_resp = self._http_client.post(
                    list_url,
                    json={"prefix": f"{user_id}/", "limit": 1000},
                    headers=list_headers,
                    timeout=15.0,
                )
            else:
                with httpx.Client(timeout=15.0) as client:
                    list_resp = client.post(
                        list_url,
                        json={"prefix": f"{user_id}/", "limit": 1000},
                        headers=list_headers,
                    )
            if list_resp.is_success:
                for entry in list_resp.json():
                    name = entry.get("name")
                    if isinstance(name, str) and name:
                        candidate = name if "/" in name else f"{user_id}/{name}"
                        try:
                            targets.add(validate_user_object_path(user_id, candidate))
                        except StorageAccessDeniedError:
                            continue
        except httpx.HTTPError:
            pass

        if not targets:
            return 0

        return self._delete_paths(sorted(targets), bearer_token)

    def _delete_paths(self, target_list: list[str], bearer_token: str) -> int:
        delete_url = f"{self._supabase_url}/storage/v1/object/{self._bucket}"
        del_headers = self._headers(bearer_token, content_type="application/json")
        try:
            if self._http_client is not None:
                del_resp = self._http_client.request(
                    "DELETE",
                    delete_url,
                    json={"prefixes": target_list},
                    headers=del_headers,
                    timeout=20.0,
                )
            else:
                with httpx.Client(timeout=20.0) as client:
                    del_resp = client.request(
                        "DELETE",
                        delete_url,
                        json={"prefixes": target_list},
                        headers=del_headers,
                    )
            del_resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise StorageUploadError("Failed to delete user photos from storage.") from exc

        return len(target_list)


class FakeStorageClient:
    """In-memory private storage client enforcing strict user folder isolation."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def upload(
        self,
        object_path: str,
        data: bytes,
        content_type: str,
        bearer_token: str,
    ) -> str:
        _ = (content_type, bearer_token)
        self.objects[object_path] = data
        return object_path

    def create_signed_url(
        self,
        object_path: str,
        bearer_token: str,
        user_id: uuid.UUID,
        expires_in: int = 60,
    ) -> str:
        _ = bearer_token
        clean_path = validate_user_object_path(user_id, object_path)
        if clean_path not in self.objects:
            raise StorageObjectNotFoundError("Photo not found.")
        bounded_ttl = max(10, min(expires_in, 300))
        sig = uuid.uuid4().hex
        return f"https://storage.local/signed/{clean_path}?token={sig}&expires_in={bounded_ttl}"

    def delete_photo(self, user_id: uuid.UUID, path: str, bearer_token: str) -> None:
        self.objects.pop(validate_user_object_path(user_id, path), None)

    def delete_user_objects(
        self,
        user_id: uuid.UUID,
        object_paths: list[str],
        bearer_token: str,
    ) -> int:
        _ = bearer_token
        prefix = f"{user_id}/"
        keys_to_delete = [key for key in self.objects if key.startswith(prefix)]
        for raw_path in object_paths:
            if raw_path in self.objects and raw_path.startswith(prefix):
                if raw_path not in keys_to_delete:
                    keys_to_delete.append(raw_path)
        for key in keys_to_delete:
            self.objects.pop(key, None)
        return len(keys_to_delete)
