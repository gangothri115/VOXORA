import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import Base, engine
from app.models.user import User
from app.models.contact import Contact
from app.models.call_record import CallRecord
from app.models.user_preferences import UserPreferences
from app.models.user_session import UserSession
from app.models.auth_token import AuthToken
from app.models.push_subscription import PushSubscription
from app.routes.auth import router as auth_router
from app.routes.contacts import router as contacts_router
from app.routes.calls import router as calls_router
from app.routes.history import router as history_router
from app.routes.preferences import router as preferences_router
from app.routes.push import router as push_router

# create_all only creates MISSING tables (e.g. user_preferences). It never alters existing
# tables, so column additions live in backend/migrate.py -- run it after pulling updates.
_secret = os.getenv("JWT_SECRET", "")
if len(_secret) < 32 or "CHANGE_ME" in _secret:
    raise RuntimeError("JWT_SECRET must be set in backend/.env to a random value of at least 32 characters")

Base.metadata.create_all(bind=engine)

app = FastAPI(title="VOXORA API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip() for origin in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",") if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(auth_router)
app.include_router(contacts_router)
app.include_router(calls_router)
app.include_router(history_router)
app.include_router(preferences_router)
app.include_router(push_router)

@app.get("/health")
def health():
    return {"status": "healthy", "service": "VOXORA API"}
