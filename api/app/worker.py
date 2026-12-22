"""Background worker: simulations from the PostgreSQL queue, clean-up and the nightly demo reset."""

import logging
import signal
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.config import get_settings
from app.core.db import session_scope
from app.services import simulations

log = logging.getLogger("worker")
BERLIN = ZoneInfo("Europe/Berlin")


def next_reset(now: datetime, at: str) -> datetime:
    hour, minute = (int(x) for x in at.split(":"))
    t = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    return t if t > now else t + timedelta(days=1)


def main() -> None:
    s = get_settings()
    stop = False

    def _stop(*_: object) -> None:
        nonlocal stop
        stop = True

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    reset_at = next_reset(datetime.now(BERLIN), s.demo_reset_time)
    clean_at = 0.0
    log.info("worker started, demo reset %s", reset_at if s.demo_mode else "off")
    while not stop:
        try:
            with session_scope() as db:
                job = simulations.claim(db)
                if job:
                    t = time.monotonic()
                    simulations.execute(db, job)
                    log.info("simulation %s finished in %.1f s", job, time.monotonic() - t)
                    continue
                if time.monotonic() > clean_at:
                    clean_at = time.monotonic() + 600
                    n = simulations.cleanup(db)
                    if n:
                        log.info("deleted %s unsaved simulations", n)
            if s.demo_mode and datetime.now(BERLIN) >= reset_at:
                from app.seed.seeder import reset

                reset_at = next_reset(datetime.now(BERLIN), s.demo_reset_time)
                reset()
                log.info("demo data rebuilt")
        except Exception:
            log.exception("worker loop")
            time.sleep(5)
        time.sleep(0.7)
