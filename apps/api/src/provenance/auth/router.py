"""Authentication endpoints."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, computed_field

from provenance.api.dependencies import client_ip
from provenance.auth.deletion import delete_account
from provenance.auth.demo import DEMO_EMAILS, DemoAccount, ensure_demo_user, is_demo_user
from provenance.auth.dependencies import SESSION_COOKIE, CurrentUser
from provenance.auth.models import User
from provenance.auth.passwords import verify_password
from provenance.auth.service import (
    authenticate,
    create_session,
    normalize_email,
    register_user,
    revoke_session,
)
from provenance.core.config import Settings
from provenance.core.errors import (
    DemoProtectedError,
    ForbiddenError,
    InvalidCredentialsError,
    NotFoundError,
)
from provenance.db.engine import DbSession

router = APIRouter(prefix="/auth", tags=["auth"])

NormalizedEmail = Annotated[EmailStr, BeforeValidator(normalize_email)]


class RegisterIn(BaseModel):
    email: NormalizedEmail
    password: str = Field(min_length=10, max_length=128)
    display_name: str = Field(min_length=1, max_length=120)


class LoginIn(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=128)


class DeleteAccountIn(BaseModel):
    password: str = Field(max_length=128)


class DemoLoginIn(BaseModel):
    account: DemoAccount = "primary"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    display_name: str

    @computed_field  # type: ignore[prop-decorator]
    @property
    def is_demo(self) -> bool:
        """The shared demo accounts: the web app shows its guided tour to these only."""
        return self.email in DEMO_EMAILS


def _set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.session_ttl_hours * 3600,
        httponly=True,
        samesite="lax",
        secure=settings.app_env == "production",
        path="/",
    )


async def _start_session(request: Request, response: Response, db: DbSession, user: User) -> None:
    """Issue a fresh session, revoking any session the browser already holds."""
    settings: Settings = request.app.state.settings
    previous = request.cookies.get(SESSION_COOKIE)
    if previous:
        await revoke_session(db, previous)
    _set_session_cookie(response, await create_session(db, user, settings), settings)


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    body: RegisterIn, request: Request, response: Response, db: DbSession
) -> UserOut:
    settings: Settings = request.app.state.settings
    ip = client_ip(request, frozenset(settings.trusted_proxies), settings.forwarded_hops)
    request.app.state.register_limiter.check_and_record(ip)
    user = await register_user(db, body.email, body.password, body.display_name)
    await _start_session(request, response, db, user)
    return UserOut.model_validate(user)


@router.post("/login")
async def login(body: LoginIn, request: Request, response: Response, db: DbSession) -> UserOut:
    email = normalize_email(body.email)
    settings: Settings = request.app.state.settings
    ip = client_ip(request, frozenset(settings.trusted_proxies), settings.forwarded_hops)
    limiter = request.app.state.login_limiter
    limiter.check(email, ip)
    limiter.record_attempt(ip)
    try:
        user = await authenticate(db, email, body.password)
    except InvalidCredentialsError:
        limiter.record_failure(email)
        raise
    await _start_session(request, response, db, user)
    return UserOut.model_validate(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(request: Request, response: Response, db: DbSession) -> None:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        await revoke_session(db, token)
    response.delete_cookie(SESSION_COOKIE, path="/")


@router.post("/delete-account", status_code=status.HTTP_204_NO_CONTENT)
async def remove_account(
    body: DeleteAccountIn,
    request: Request,
    response: Response,
    user: CurrentUser,
    db: DbSession,
) -> None:
    """Permanently delete the signed-in account and everything it owns."""
    if is_demo_user(user):
        raise DemoProtectedError("The demo account is shared and can't be deleted.")
    settings: Settings = request.app.state.settings
    ip = client_ip(request, frozenset(settings.trusted_proxies), settings.forwarded_hops)
    limiter = request.app.state.login_limiter
    limiter.check(user.email, ip)
    limiter.record_attempt(ip)
    if not verify_password(user.password_hash, body.password):
        limiter.record_failure(user.email)
        # 403, not 401: the session is fine, so the web app must not sign the user out.
        msg = "That password is not correct."
        raise ForbiddenError(msg)
    # Request rows still in the buffer would otherwise be written, with the user id, afterwards.
    await request.app.state.telemetry.flush()
    await delete_account(db, user)
    request.state.user_id = None  # nor should this request's own row name them
    response.delete_cookie(SESSION_COOKIE, path="/")


@router.get("/me")
async def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.post("/demo-login")
async def demo_login(
    body: DemoLoginIn, request: Request, response: Response, db: DbSession
) -> UserOut:
    settings: Settings = request.app.state.settings
    if not settings.demo_mode:
        msg = "Not found."
        raise NotFoundError(msg)
    ip = client_ip(request, frozenset(settings.trusted_proxies), settings.forwarded_hops)
    request.app.state.demo_limiter.check_and_record(ip)
    user = await ensure_demo_user(db, body.account)
    await _start_session(request, response, db, user)
    return UserOut.model_validate(user)
