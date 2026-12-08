from sqlalchemy import Integer, String, DateTime, ForeignKey, Float, BigInteger, func
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base

class CallRecord(Base):
    __tablename__ = "call_records"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    peer_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    peer_name: Mapped[str] = mapped_column(String(100), nullable=False)
    direction: Mapped[str] = mapped_column(String(10), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="completed")
    started_at: Mapped[DateTime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ended_at: Mapped[DateTime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=0)
    bytes_sent: Mapped[int] = mapped_column(BigInteger, default=0)
    bytes_received: Mapped[int] = mapped_column(BigInteger, default=0)
    packet_loss: Mapped[float] = mapped_column(Float, default=0)
    jitter_ms: Mapped[float] = mapped_column(Float, default=0)
    rtt_ms: Mapped[float] = mapped_column(Float, default=0)
