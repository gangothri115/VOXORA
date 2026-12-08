from typing import Literal
from pydantic import BaseModel, ConfigDict

Theme = Literal["light", "dark"]
Language = Literal["en", "es", "fr", "de", "ar", "ja"]
Availability = Literal["priority_emergency", "allow_all", "emergency_only"]


class PreferencesResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    theme: Theme
    language: Language
    notify_weak_network: bool
    notify_weekly_digest: bool
    availability_mode: Availability
    silent_mode: bool
    hide_busy_status: bool


class PreferencesUpdate(BaseModel):
    """Partial update: only supplied fields change. Unknown fields are rejected."""
    model_config = ConfigDict(extra="forbid")

    theme: Theme | None = None
    language: Language | None = None
    notify_weak_network: bool | None = None
    notify_weekly_digest: bool | None = None
    availability_mode: Availability | None = None
    silent_mode: bool | None = None
    hide_busy_status: bool | None = None
