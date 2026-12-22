"""Passwords (Argon2id) and opaque session tokens. Only token hashes are stored."""

import hashlib
import secrets
import threading
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

SESSION_COOKIE = "sp_session"
SESSION_TTL = timedelta(days=7)

# OWASP profile with 19 MiB, and two hashes at a time: a burst of sign-ins must not use up the memory of the container.
_hasher = PasswordHasher(memory_cost=19456, time_cost=2, parallelism=1)
_slots = threading.BoundedSemaphore(2)
_DUMMY_HASH = _hasher.hash("timing-equaliser")  # same login time for unknown addresses


def hash_password(password: str) -> str:
    with _slots:
        return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    try:
        with _slots:
            return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, InvalidHashError):
        return False


def new_token() -> str:
    return secrets.token_urlsafe(32)


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()
