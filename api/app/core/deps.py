"""Request dependencies: session, roles, demo guard, origin check and rate limits."""

import ipaddress
import re
from collections.abc import Callable
from datetime import UTC, datetime

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import User, UserSession

from .config import get_settings
from .db import get_db
from .errors import AppError, forbidden
from .ratelimit import limiter
from .security import SESSION_COOKIE, sha256

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

# A demo account may use the designer (nothing is saved to an account) and sign out. All other writes stop here,
# before any handler runs.
DEMO_ALLOWED = re.compile(r"^/api/v1/(designer/[a-z-]+|simulations|meter-uploads|auth/logout)$")


def client_ip(request: Request) -> str:
    if get_settings().trust_proxy_headers:
        fwd = request.headers.get("x-forwarded-for")
        if fwd:
            return fwd.split(",")[-1].strip()  # the entry added by our own proxy
    return request.client.host if request.client else ""


def rate_key(request: Request) -> str:
    """One IPv4 address or one IPv6 /64 network."""
    try:
        ip = ipaddress.ip_address(client_ip(request))
    except ValueError:
        return "unknown"
    return str(ip) if ip.version == 4 else str(ipaddress.ip_network(f"{ip}/64", strict=False))


def limit(name: str, per: Callable[[], int], window: float = 60.0) -> Callable[[Request], None]:
    def dep(request: Request) -> None:
        if not limiter.hit(f"{name}:{rate_key(request)}", per(), window):
            raise AppError(429, "rate_limited", "Zu viele Anfragen. Bitte warten Sie einen Moment.")

    return dep


def check_origin(request: Request) -> None:
    """CSRF: a write with an Origin header must come from our own site (the cookie is SameSite=Lax as well)."""
    if request.method in SAFE_METHODS:
        return
    origin = request.headers.get("origin")
    if origin and origin != get_settings().public_origin:
        raise AppError(403, "bad_origin", "Die Anfrage kam von einer fremden Seite.")


def optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    row = db.scalar(select(UserSession).where(UserSession.token_hash == sha256(token), UserSession.expires_at > datetime.now(UTC)))
    user = db.get(User, row.user_id) if row else None
    if user is None or not user.is_active:
        return None
    if user.is_demo and request.method not in SAFE_METHODS and not DEMO_ALLOWED.match(request.url.path):
        raise AppError(403, "demo_read_only", "Dieses Demo-Konto kann nichts speichern oder ändern.")
    return user


def current_user(user: User | None = Depends(optional_user)) -> User:
    if user is None:
        raise AppError(401, "unauthenticated", "Bitte melden Sie sich an.")
    return user


def may_see(user: User, owner: User) -> bool:
    """Own records, and for planning and administration those of all customers. Anybody can open the demo accounts, so these see made-up people only."""
    return user.id == owner.id or (user.role in ("planner", "admin") and (owner.is_seed or not user.is_demo))


def require(*roles: str) -> Callable[..., User]:
    def dep(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise forbidden()
        return user

    return dep


ADMIN = require("admin")
STAFF = require("planner", "admin")
