"""RFC 9457 problem details. Every error carries a stable `code`; the frontend translates by code."""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError
from starlette.exceptions import HTTPException as StarletteHTTPException

PROBLEM = "application/problem+json"


class AppError(Exception):
    def __init__(self, status: int, code: str, detail: str, extra: dict[str, Any] | None = None):
        super().__init__(detail)
        self.status, self.code, self.detail, self.extra = status, code, detail, extra or {}


def not_found(what: str = "Eintrag") -> AppError:
    return AppError(404, "not_found", f"{what} wurde nicht gefunden.")


def forbidden() -> AppError:
    return AppError(403, "forbidden", "Für diese Aktion fehlt die Berechtigung.")


def conflict(code: str, detail: str) -> AppError:
    return AppError(409, code, detail)


def problem(status: int, code: str, detail: str, extra: dict[str, Any] | None = None) -> JSONResponse:
    body = {"type": "about:blank", "title": code, "status": status, "detail": detail, "code": code, **(extra or {})}
    return JSONResponse(body, status_code=status, media_type=PROBLEM)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return problem(exc.status, exc.code, exc.detail, exc.extra)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [
            {"location": ".".join(str(p) for p in e["loc"]), "message": str(e["msg"]).removeprefix("Value error, ")} for e in exc.errors()
        ]
        return problem(422, "validation_failed", "Bitte die Eingaben prüfen.", {"errors": errors[:20]})

    @app.exception_handler(DataError)
    async def _data(_: Request, exc: DataError) -> JSONResponse:
        """A value the database cannot store or compare, such as a zero character in a search."""
        return problem(422, "validation_failed", "Bitte die Eingaben prüfen.")

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed"}.get(exc.status_code, "http_error")
        return problem(exc.status_code, code, str(exc.detail))
