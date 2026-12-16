"""Service helper to delete all user-owned records and private meal photos."""

import uuid

from fastapi import status

from app.clients.storage import StorageClient, StorageUploadError
from app.errors import AppError
from app.repositories.account import AccountRepository


def delete_account_data(
    repo: AccountRepository,
    storage_client: StorageClient,
    user_id: uuid.UUID,
    bearer_token: str,
) -> None:
    """Remove all stored photos and delete all user-owned rows across every table."""
    photo_paths = repo.list_user_photo_paths(user_id)
    try:
        storage_client.delete_user_objects(
            user_id=user_id,
            object_paths=photo_paths,
            bearer_token=bearer_token,
        )
    except StorageUploadError as exc:
        raise AppError(
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="storage_delete_failed",
            message="Could not delete your stored meal photos right now. Please try again.",
        ) from exc

    repo.delete_user_data(user_id)
