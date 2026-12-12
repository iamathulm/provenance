# ADR-0011: Server-side sessions and a same-origin proxy

- **Status:** Accepted
- **Date:** 2026-12-12 (records a decision made on 2026-11-26)

## Context

The web app and the API are separate services, hosted on different domains in the live demo. Sign-in has to be private per user, revocable at once (deleting an account ends its sessions) and free.

## Decision

- **Own email and password**, hashed with argon2id, with rate-limited sign-in that does not reveal whether an email exists.
- **Opaque session tokens** in Postgres, which stores only their SHA-256. A session ends after 12 hours, or 2 hours idle, or on sign-out or account deletion.
- **`HttpOnly`, `SameSite=Lax` cookies**, `Secure` in production.
- **The browser talks to one origin.** Next.js rewrites `/api/*` to the API, so the cookie stays first-party and the API needs no CORS. State-changing requests from a foreign `Origin` are refused (`observability/origin.py`).

## Alternatives considered

- **Signed JWTs:** no database read per request, but revoking one needs a denylist, which is the session table again.
- **A hosted identity provider:** another account, another free tier to outlive, and reviewers would need it to run the project locally.
- **Calling the API directly from the browser:** needs CORS and third-party cookies, which browsers increasingly block.

## Consequences

- One database read per authenticated request.
- Streamed answers and uploads pass through the proxy, so its body limit and timeout are set in `apps/web/next.config.ts` (11 MB, 120 s).
- No password reset or email verification: both need an email service.
