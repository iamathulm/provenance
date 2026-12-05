"""Request dependencies for the signed-in user."""

import uuid
from typing import Annotated

from fastapi import Depends, Request

from provenance.auth.models import User
from provenance.auth.service import resolve_session, session_id_of
from provenance.core.errors import AuthenticationError
from provenance.db.engine import DbSession

SESSION_COOKIE = "provenance_session"


async def current_user(request: Request, db: DbSession) -> User:
    token = request.cookies.get(SESSION_COOKIE)
    user = await resolve_session(db, token, request.app.state.settings) if token else None
    if user is None:
        msg = "Sign in to continue."
        raise AuthenticationError(msg)
    request.state.user_id = user.id
    return user


CurrentUser = Annotated[User, Depends(current_user)]


async def current_session_id(request: Request, db: DbSession, _user: CurrentUser) -> uuid.UUID:
    """The signed-in session's id (the user check above has already validated the cookie)."""
    session_id = await session_id_of(db, request.cookies[SESSION_COOKIE])
    if session_id is None:  # revoked between the two lookups
        msg = "Sign in to continue."
        raise AuthenticationError(msg)
    return session_id


SessionId = Annotated[uuid.UUID, Depends(current_session_id)]
