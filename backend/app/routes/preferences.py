from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.user_preferences import UserPreferences
from app.routes.auth import get_current_user
from app.schemas.preferences import PreferencesResponse, PreferencesUpdate

router = APIRouter(prefix="/api/preferences", tags=["Preferences"])

DEFAULTS = {
    "theme": "dark",
    "language": "en",
    "notify_weak_network": True,
    "notify_weekly_digest": False,
    "availability_mode": "allow_all",
    "silent_mode": False,
    "hide_busy_status": True,
}


def get_preferences_for(db: Session, user_id: int) -> dict:
    row = db.get(UserPreferences, user_id)
    if not row:
        return dict(DEFAULTS)
    return {key: getattr(row, key) for key in DEFAULTS}


@router.get("", response_model=PreferencesResponse)
def read_preferences(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    # Existing users have no row yet: return defaults without writing anything.
    return get_preferences_for(db, user.id)


@router.patch("", response_model=PreferencesResponse)
def update_preferences(
    data: PreferencesUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    changes = data.model_dump(exclude_none=True)
    current = get_preferences_for(db, user.id)
    changes = {k: v for k, v in changes.items() if current[k] != v}

    if not changes:  # nothing to write
        return current

    row = db.get(UserPreferences, user.id)
    if not row:
        row = UserPreferences(user_id=user.id, **current)  # identity from the token, never the client
        db.add(row)
    for key, value in changes.items():
        setattr(row, key, value)
    db.commit()
    return get_preferences_for(db, user.id)
