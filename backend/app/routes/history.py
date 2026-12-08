from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.call_record import CallRecord
from app.models.user import User
from app.routes.auth import get_current_user
from app.services.relations import users_related

router = APIRouter(prefix="/api", tags=["Call History"])

CallOutcomeStatus = Literal["completed", "missed", "rejected", "failed", "cancelled"]


class StartCall(BaseModel):
    peer_id: int
    direction: Literal["incoming", "outgoing"]
    started_at: datetime | None = None


class FinishCall(BaseModel):
    status: CallOutcomeStatus = "completed"
    duration_seconds: int = Field(default=0, ge=0, le=86400)
    bytes_sent: int = Field(default=0, ge=0)
    bytes_received: int = Field(default=0, ge=0)
    packet_loss: float = Field(default=0, ge=0, le=100)
    jitter_ms: float = Field(default=0, ge=0)
    rtt_ms: float = Field(default=0, ge=0)


def record_json(row: CallRecord) -> dict:
    return {
        "id": row.id,
        "peer_id": row.peer_id,
        "peer_name": row.peer_name,
        "direction": row.direction,
        "status": row.status,
        "started_at": row.started_at,
        "ended_at": row.ended_at,
        "duration_seconds": row.duration_seconds,
        "bytes_sent": row.bytes_sent,
        "bytes_received": row.bytes_received,
        "data_mb": round((row.bytes_sent + row.bytes_received) / 1048576, 4),
        "packet_loss": row.packet_loss,
        "jitter_ms": row.jitter_ms,
        "rtt_ms": row.rtt_ms,
    }


def apply_date_filter(query, start_date: date | None = None, end_date: date | None = None):
    if start_date:
        query = query.filter(
            CallRecord.started_at >= datetime.combine(start_date, time.min, tzinfo=timezone.utc)
        )
    if end_date:
        query = query.filter(
            CallRecord.started_at < datetime.combine(
                end_date + timedelta(days=1), time.min, tzinfo=timezone.utc
            )
        )
    return query


def build_analytics(rows: list[CallRecord], outcome_counts: dict[str, int] | None = None) -> dict:
    count = len(rows)
    duration = sum(int(row.duration_seconds or 0) for row in rows)
    sent = sum(int(row.bytes_sent or 0) for row in rows)
    received = sum(int(row.bytes_received or 0) for row in rows)

    def average(field: str):
        values = [float(getattr(row, field)) for row in rows if getattr(row, field) is not None]
        return round(sum(values) / len(values), 2) if values else None

    daily = defaultdict(lambda: {"calls": 0, "data_bytes": 0, "duration_seconds": 0})

    for row in rows:
        day = row.started_at.date().isoformat() if row.started_at else "unknown"
        daily[day]["calls"] += 1
        daily[day]["data_bytes"] += int(row.bytes_sent or 0) + int(row.bytes_received or 0)
        daily[day]["duration_seconds"] += int(row.duration_seconds or 0)

    daily_usage = [
        {
            "date": day,
            "calls": values["calls"],
            "data_bytes": values["data_bytes"],
            "data_mb": round(values["data_bytes"] / 1048576, 4),
            "duration_seconds": values["duration_seconds"],
        }
        for day, values in sorted(daily.items()) if day != "unknown"
    ]

    return {
        "total_calls": count,
        "total_duration_seconds": duration,
        "total_data_bytes": sent + received,
        "total_data_mb": round((sent + received) / 1048576, 4),
        "average_duration_seconds": round(duration / count, 1) if count else 0,
        "average_packet_loss": average("packet_loss"),
        "average_jitter_ms": average("jitter_ms"),
        "average_rtt_ms": average("rtt_ms"),
        "has_data": count > 0,
        "daily_usage": daily_usage,
        "outcome_counts": outcome_counts or {
            "completed": count,
            "missed": 0,
            "rejected": 0,
            "failed": 0,
            "cancelled": 0,
        },
    }


@router.post("/call-history", status_code=201)
def start_record(
    data: StartCall,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    peer = db.get(User, data.peer_id)
    if not peer or not peer.is_active or peer.id == user.id or not users_related(db, user.id, peer.id):
        # Same answer for "does not exist" and "not related to you": no user enumeration.
        raise HTTPException(404, "Call participant not found")

    now = datetime.now(timezone.utc)
    started_at = data.started_at or now
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)
    if started_at > now + timedelta(minutes=5):
        started_at = now

    row = CallRecord(
        owner_id=user.id,
        peer_id=peer.id,
        peer_name=peer.name,
        direction=data.direction,
        status="in_progress",
        started_at=started_at,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return record_json(row)


@router.patch("/call-history/{record_id}")
def finish_record(
    record_id: int,
    data: FinishCall,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    row = db.query(CallRecord).filter(
        CallRecord.id == record_id,
        CallRecord.owner_id == user.id,
    ).first()

    if not row:
        raise HTTPException(404, "Call record not found")
    if row.status != "in_progress":
        return record_json(row)

    row.status = data.status
    row.ended_at = datetime.now(timezone.utc)
    row.duration_seconds = data.duration_seconds if data.status == "completed" else 0
    row.bytes_sent = data.bytes_sent if data.status == "completed" else 0
    row.bytes_received = data.bytes_received if data.status == "completed" else 0
    row.packet_loss = data.packet_loss if data.status == "completed" else 0
    row.jitter_ms = data.jitter_ms if data.status == "completed" else 0
    row.rtt_ms = data.rtt_ms if data.status == "completed" else 0

    db.commit()
    db.refresh(row)
    return record_json(row)


@router.get("/call-history")
def call_history(
    limit: int = Query(50, ge=1, le=100),
    start_date: date | None = None,
    end_date: date | None = None,
    status_filter: CallOutcomeStatus | None = Query(None, alias="status"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if start_date and end_date and start_date > end_date:
        raise HTTPException(422, "start_date must be on or before end_date")

    query = db.query(CallRecord).filter(
        CallRecord.owner_id == user.id,
        CallRecord.status != "in_progress",
    )
    if status_filter:
        query = query.filter(CallRecord.status == status_filter)
    query = apply_date_filter(query, start_date, end_date)

    rows = query.order_by(desc(CallRecord.started_at), desc(CallRecord.id)).limit(limit).all()
    return [record_json(row) for row in rows]


@router.get("/call-analytics")
def call_analytics(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if start_date and end_date and start_date > end_date:
        raise HTTPException(422, "start_date must be on or before end_date")

    query = db.query(CallRecord).filter(
        CallRecord.owner_id == user.id,
        CallRecord.status != "in_progress",
    )
    query = apply_date_filter(query, start_date, end_date)

    all_rows = query.order_by(CallRecord.started_at.asc()).all()
    outcome_counts = {"completed": 0, "missed": 0, "rejected": 0, "failed": 0, "cancelled": 0}
    completed_rows: list[CallRecord] = []
    for row in all_rows:
        if row.status in outcome_counts:
            outcome_counts[row.status] += 1
        if row.status == "completed":
            completed_rows.append(row)

    result = build_analytics(completed_rows, outcome_counts=outcome_counts)
    result["start_date"] = start_date.isoformat() if start_date else None
    result["end_date"] = end_date.isoformat() if end_date else None
    return result
