import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.audit import audit
from app.core.config import get_settings
from app.core.db import get_db
from app.core.deps import current_user, limit, optional_user
from app.core.errors import AppError, conflict, not_found
from app.core.security import SESSION_COOKIE, SESSION_TTL, hash_password, new_token, sha256, verify_password
from app.models import User, UserSession
from app.schemas import Line

router = APIRouter(prefix="/auth", tags=["auth"])
login_limit = limit("login", lambda: get_settings().login_rate_per_minute)

Role = Literal["customer", "planner", "installer", "admin"]


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    email: str
    name: str
    phone: str
    role: Role
    is_demo: bool


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=200)


class RegisterIn(BaseModel):
    email: EmailStr
    name: Line = Field(min_length=2, max_length=120)
    password: str = Field(min_length=10, max_length=200)
    phone: str = Field(default="", max_length=40, pattern=r"^[0-9 +()/\-]*$")


class DemoLoginIn(BaseModel):
    role: Role


class PasswordIn(BaseModel):
    password: str = Field(max_length=200)


def start_session(db: Session, response: Response, user: User) -> None:
    token = new_token()
    db.add(UserSession(user_id=user.id, token_hash=sha256(token), expires_at=datetime.now(UTC) + SESSION_TTL))
    db.commit()
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=int(SESSION_TTL.total_seconds()),
        httponly=True,
        secure=get_settings().cookie_secure,
        samesite="lax",
        path="/",
    )


@router.post("/login", dependencies=[Depends(login_limit)])
def login(body: LoginIn, response: Response, db: Session = Depends(get_db)) -> UserOut:
    user = db.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    ok = verify_password(body.password, user.password_hash if user else None)
    if not ok or user is None or not user.is_active:
        raise AppError(401, "bad_credentials", "E-Mail oder Passwort stimmt nicht.")
    start_session(db, response, user)
    return UserOut.model_validate(user)


@router.post("/demo-login", dependencies=[Depends(login_limit)])
def demo_login(body: DemoLoginIn, response: Response, db: Session = Depends(get_db)) -> UserOut:
    """One click, no password. Works only in demo mode and only for the read-only demo accounts."""
    if not get_settings().demo_mode:
        raise not_found()
    user = db.scalar(select(User).where(User.is_demo, User.role == body.role, User.is_active))
    if user is None:
        raise not_found("Demo-Konto")
    start_session(db, response, user)
    return UserOut.model_validate(user)


@router.post("/register", status_code=201, dependencies=[Depends(limit("register", lambda: 10, 3600))])
def register(body: RegisterIn, response: Response, db: Session = Depends(get_db)) -> UserOut:
    if db.scalar(select(User.id).where(func.lower(User.email) == body.email.lower())):
        raise conflict("email_taken", "Zu dieser E-Mail-Adresse gibt es bereits ein Konto.")
    user = User(
        email=body.email.lower(), name=body.name.strip(), phone=body.phone, role="customer", password_hash=hash_password(body.password)
    )
    db.add(user)
    db.flush()
    audit(db, user, "register", "user", user.id)
    start_session(db, response, user)
    return UserOut.model_validate(user)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Session = Depends(get_db)) -> None:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        db.execute(delete(UserSession).where(UserSession.token_hash == sha256(token)))
        db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")


@router.get("/me")
def me(user: User | None = Depends(optional_user)) -> UserOut | None:
    return UserOut.model_validate(user) if user else None


@router.post("/delete-account", status_code=204)
def delete_account(body: PasswordIn, response: Response, user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    """DSGVO Art. 17: a customer removes the account with all designs."""
    if user.role != "customer":
        raise AppError(403, "forbidden", "Mitarbeiterkonten löscht die Verwaltung.")
    if not verify_password(body.password, user.password_hash):
        raise AppError(401, "bad_credentials", "Das Passwort stimmt nicht.")
    remove_customer(db, user)
    db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")


def remove_customer(db: Session, user: User) -> None:
    from app.models import Design, DesignVersion, Simulation
    from app.services import projects

    for design_id in db.scalars(select(Design.id).where(Design.owner_id == user.id)).all():
        projects.remove_for_design(db, design_id)
    designs = select(Design.id).where(Design.owner_id == user.id)
    db.execute(delete(DesignVersion).where(DesignVersion.design_id.in_(designs)))
    db.execute(delete(Design).where(Design.owner_id == user.id))
    db.execute(delete(Simulation).where(Simulation.owner_id == user.id))
    db.execute(delete(User).where(User.id == user.id))
