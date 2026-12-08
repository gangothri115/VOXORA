from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base


class UserPreferences(Base):
    """Account-level preferences. One row per user, created lazily on first save."""
    __tablename__ = "user_preferences"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    theme: Mapped[str] = mapped_column(String(10), nullable=False, default="dark")
    language: Mapped[str] = mapped_column(String(10), nullable=False, default="en")

    # Notification preferences
    notify_weak_network: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notify_weekly_digest: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Smart Call Privacy
    availability_mode: Mapped[str] = mapped_column(
        String(24), nullable=False, default="allow_all"
    )
    silent_mode: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    hide_busy_status: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
