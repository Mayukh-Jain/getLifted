"""One opt-in, generic push per local day. Run worker every minute."""
from urllib.parse import urlsplit
from uuid import UUID
import time

import httpx
from jose import jwt
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.session import get_engine
from app.errors import AppError

HOSTS = {"fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com"}


def push_origin(endpoint: str) -> str:
    parts = urlsplit(endpoint)
    if (parts.scheme != "https" or parts.netloc not in HOSTS or not parts.path.startswith("/")
            or parts.fragment or any(c.isspace() for c in endpoint)):
        raise ValueError("Unsupported push provider")
    return "https://" + parts.netloc


class Reminder(BaseModel):
    endpoint: str = Field(max_length=2048)
    zone: str = Field(max_length=80)
    minute: int = Field(ge=0,le=1439)
    weekdays: list[int] = Field(min_length=1,max_length=7)

    @field_validator("endpoint")
    @classmethod
    def valid_provider(cls, value: str) -> str:
        push_origin(value)
        return value

    @field_validator("weekdays")
    @classmethod
    def valid_days(cls, value: list[int]) -> list[int]:
        if not set(value)<=set(range(7)):
            raise ValueError("Invalid weekday")
        return value


def schedule(session: Session, uid: UUID, data: Reminder | None) -> None:
    if data is None:
        session.execute(text("DELETE FROM workout_reminders WHERE user_id=:uid"),{"uid":uid})
        return
    settings = get_settings()
    if not all([settings.vapid_subject,settings.vapid_private_key,settings.vapid_public_key]):
        raise AppError(status_code=503,code="push_disabled",message="Push is not configured.")
    if not session.scalar(text("SELECT 1 FROM pg_timezone_names WHERE name=:zone"),{"zone":data.zone}):
        raise AppError(status_code=422,code="zone",message="Invalid time zone.")
    session.execute(text("""INSERT INTO workout_reminders(user_id,endpoint,zone,minute_of_day,weekdays)
        VALUES (:uid,:endpoint,:zone,:minute,:weekdays)
        ON CONFLICT(user_id) DO UPDATE SET endpoint=:endpoint,zone=:zone,
        minute_of_day=:minute,weekdays=:weekdays"""),{"uid":uid,**data.model_dump()})


def deliver() -> None:
    settings = get_settings()
    if not all([settings.vapid_subject,settings.vapid_private_key,settings.vapid_public_key]):
        raise RuntimeError("Missing Web Push configuration")
    with get_engine(settings.database_url).begin() as connection:
        due = connection.execute(text("""
            SELECT r.user_id,endpoint,local_time::date AS today
            FROM workout_reminders r JOIN pg_timezone_names z ON z.name=r.zone
            CROSS JOIN LATERAL (SELECT now() AT TIME ZONE z.name AS local_time) t
            WHERE sent_on IS DISTINCT FROM local_time::date
            AND extract(isodow FROM local_time)::int - 1 = ANY(weekdays)
            AND (extract(hour FROM local_time)*60 + extract(minute FROM local_time) - minute_of_day)
                BETWEEN 0 AND 9 LIMIT 100 FOR UPDATE OF r SKIP LOCKED
        """)).mappings().all()
        for row in due:
            try:
                aud = push_origin(row["endpoint"])
                token = jwt.encode({"aud":aud,"exp":int(time.time())+3600,"sub":settings.vapid_subject},
                    settings.vapid_private_key.replace("\\n","\n"),algorithm="ES256")
                response = httpx.post(row["endpoint"],timeout=5,follow_redirects=False,
                    headers={"TTL":"600","Authorization":f"vapid t={token}, k={settings.vapid_public_key}"})
            except (ValueError,httpx.HTTPError):
                continue
            if response.status_code in (404,410):
                connection.execute(text("DELETE FROM workout_reminders WHERE user_id=:id"),{"id":row["user_id"]})
            elif response.is_success:
                connection.execute(text("UPDATE workout_reminders SET sent_on=:day WHERE user_id=:id"),
                                   {"day":row["today"],"id":row["user_id"]})


if __name__ == "__main__":
    deliver()
