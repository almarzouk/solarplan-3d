"""Background worker: simulations and building tiles from their PostgreSQL queues, clean-up and the nightly demo reset."""

import logging
import signal
import threading
import time
from collections.abc import Callable
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.config import get_settings
from app.core.db import session_scope
from app.services import simulations, tiles

log = logging.getLogger("worker")
BERLIN = ZoneInfo("Europe/Berlin")


def next_reset(now: datetime, at: str) -> datetime:
    hour, minute = (int(x) for x in at.split(":"))
    t = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    return t if t > now else t + timedelta(days=1)


def repeat(step: Callable[[], bool], stop: threading.Event) -> None:
    """Run a step again and again: at once while it finds work, otherwise after a short pause."""
    while not stop.is_set():
        try:
            pause = 0.0 if step() else 0.7
        except Exception:
            log.exception("worker")
            pause = 5.0
        stop.wait(pause)


def tile_step() -> bool:
    with session_scope() as db:
        return tiles.work(db)


def main() -> None:
    s = get_settings()
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    reset_at = next_reset(datetime.now(BERLIN), s.demo_reset_time)
    clean_at = 0.0
    log.info("worker started, demo reset %s", reset_at if s.demo_mode else "off")

    def step() -> bool:
        nonlocal reset_at, clean_at
        with session_scope() as db:
            job = simulations.claim(db)
            if job:
                t = time.monotonic()
                simulations.execute(db, job)
                log.info("simulation %s finished in %.1f s", job, time.monotonic() - t)
                return True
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
        return False

    # In a thread of its own: a survey that answers slowly must not hold up the calculations.
    buildings = threading.Thread(target=repeat, args=(tile_step, stop), daemon=True)
    buildings.start()
    repeat(step, stop)
    buildings.join(timeout=8)  # lets a tile finish; Docker waits ten seconds
