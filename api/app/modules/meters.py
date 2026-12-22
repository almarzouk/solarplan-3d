import threading
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, Form, Response, UploadFile
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import limit, optional_user
from app.core.errors import AppError
from app.models import MeterUpload, User
from app.services import meters

router = APIRouter(prefix="/meter-uploads", tags=["meter files"])
_slots = threading.BoundedSemaphore(2)  # reading a file takes memory


@router.post("", status_code=201, dependencies=[Depends(limit("meter", lambda: 20, 3600))])
def upload(
    file: UploadFile, unit: Literal["kw", "kwh"] = Form(), user: User | None = Depends(optional_user), db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Quarter-hour values of one year. The file itself is not kept, only the values, and those only for a while."""
    if file.size is not None and file.size > meters.MAX_BYTES:
        raise AppError(422, "meter_too_large", "Die Datei ist größer als 4 MB.")
    db.commit()  # gives the connection back while the file is read
    with _slots:
        m = meters.parse(file.file.read(meters.MAX_BYTES + 1), unit)
    s = get_settings()
    owner = user if user is not None and not user.is_demo else None
    keep = timedelta(days=s.meter_ttl_days) if owner else timedelta(hours=s.anonymous_ttl_hours)
    week = m.values.reshape(365, 96)[:364].reshape(52, 7, 96).mean(axis=0)
    info = {
        "first": m.first.isoformat(), "last": m.last.isoformat(), "filled": m.filled, "peak_kw": round(m.peak_kw, 1),
        "average_day": [round(float(v) * 4, 2) for v in week.mean(axis=0).reshape(24, 4).mean(axis=1)],
    }  # fmt: skip
    row = MeterUpload(
        owner_id=owner.id if owner else None, data=meters.pack(m.values), first_weekday=m.first_weekday, annual_kwh=round(m.annual_kwh, 1),
        info=info, expires_at=datetime.now(UTC) + keep,
    )  # fmt: skip
    db.add(row)
    db.commit()
    return {"id": row.id, "annual_kwh": row.annual_kwh, "expires_at": row.expires_at, **info}


@router.get("/example.csv", dependencies=[Depends(limit("meter-example", lambda: 10))])
def example() -> Response:
    return Response(
        meters.example(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="lastgang-beispiel.csv"'},
    )
