# Google Authentication Audit

**Endpoint:** `POST /api/auth/google`  
**Audit date:** 2026-12-03  
**Overall result:** **YES** — all nine requested implementation requirements pass. The configured production deployment itself was not contacted; cookie behavior was checked from source and in a production-config simulation.

## Flow traced

1. `src/app.js:35` mounts the API router at `/api`; `src/routes/index.js:4` mounts the auth router at `/auth`.
2. `src/routes/auth.routes.js:10` registers `POST /google` with the auth rate limiter, Zod request validation, and the Google login controller.
3. `src/validators/auth.validator.js:3` accepts an `idToken` only; the endpoint does not define an email field as an authentication input.
4. `src/controllers/auth.controller.js:31-35` passes `req.body.idToken` to the auth service, signs a backend JWT, sets the cookie, and returns the user and token.
5. `src/services/auth.service.js:19-41` asks Google's OAuth client to verify the ID token and derives the normalized email from its verified payload.
6. `src/services/auth.service.js:69-100` finds an existing user by Google subject or verified email, or creates an active Student for a valid allowed-domain account; it rejects inactive accounts and saves last-login/profile data.
7. `src/middleware/auth.js:9-19` signs the application JWT and defines the cookie security options.

## Requirement results

| # | Requirement | Result | Evidence |
|---:|---|---|---|
| 1 | Google ID token is verified on the backend. | **PASS** | `src/services/auth.service.js:19-30` calls `OAuth2Client.verifyIdToken` with the configured audience, then validates subject, audience, issuer, expiry, and verified-email status. The installed SDK implementation obtains Google's signing certificates and calls its signed-JWT verifier (`node_modules/google-auth-library/build/src/auth/oauth2client.js:500-509`). |
| 2 | Email comes from the verified token, not frontend input. | **PASS** | `src/controllers/auth.controller.js:31` forwards only `idToken`; `src/services/auth.service.js:30-34` reads `payload.email`, lowercases it, and uses that value for domain checks and database lookup/creation. The focused HTTP test supplied a conflicting body email; the created account used the verified token email. |
| 3 | Only `@navgurukul.org` email addresses are allowed. | **PASS** | `src/config/env.js:13` defaults `ALLOWED_EMAIL_DOMAIN` to `navgurukul.org`; `src/services/auth.service.js:10-15` compares the complete email domain (case-insensitively) and throws HTTP 403 for a mismatch. The effective domain in the audited process was `navgurukul.org`; a non-matching domain received 403 in the focused test. |
| 4 | A valid allowed-domain user can auto-register. | **PASS** | `src/services/auth.service.js:72-89` creates an active `student` account using the verified token's `sub`, email, name, and picture when no existing Google-sub or email record is found. The focused HTTP test received 200 and confirmed the saved account used the token email and `student` role. |
| 5 | Existing allowed-domain users can log in. | **PASS** | `src/services/auth.service.js:72-80` looks up by Google subject, then by verified email and binds the subject if it is not already linked to a different Google account. Focused HTTP tests received 200 for both an existing Google-sub match and an existing email match. |
| 6 | Other email domains receive 403. | **PASS** | `src/services/auth.service.js:10-15,33` rejects the verified token email when its domain differs from the effective configured domain. The focused HTTP test received 403 for `user@example.com`. |
| 7 | Invalid or expired Google tokens are rejected. | **PASS** | SDK verification failures map to 401 at `src/services/auth.service.js:21-24`; explicit expiry is checked at `:28`. Focused HTTP tests received 401 for a simulated verifier rejection and for an expired verified payload. |
| 8 | Backend creates its own JWT/session cookie after successful authentication. | **PASS** | `src/controllers/auth.controller.js:32-35` signs a backend JWT with `signToken`, sets it as the `goaltrack_token` cookie, and returns the token in the response. `src/middleware/auth.js:9-12` signs HS256 with issuer, audience, and configured expiration. The focused HTTP test verified the returned JWT signature and claims. |
| 9 | Cookie is HttpOnly and has appropriate security settings. | **PASS** | `src/middleware/auth.js:15-19` sets `httpOnly: true`, `secure` according to production mode, and defaults SameSite to `none` in production and `lax` in development. Current local options were HttpOnly=true, Secure=false, SameSite=Lax (development). A production-config simulation with no override produced HttpOnly=true, Secure=true, SameSite=None. |

## Test evidence

- `npm test`: **54 passed, 0 failed**. The repository suite has no dedicated Google-authentication test.
- Focused ephemeral HTTP checks were run against the actual Express route/controller/service with mocked Google verification and mocked database methods:
  - Allowed-domain auto-registration: **200**; token email was used rather than the conflicting email sent in the request body.
  - Existing Google-sub user: **200**.
  - Existing verified-email user: **200**, with Google subject linked.
  - Other email domain: **403**.
  - Simulated Google-verifier rejection: **401**.
  - Expired verified payload: **401**.
  - Returned application JWT signature/issuer/audience/subject and response cookie were checked.
- Production cookie options were checked in a separate process using non-production placeholder configuration values; no database connection or secret value was printed.
- No genuine Google-issued token was used in the focused tests. The cryptographic verification evidence is the implementation's call to Google's `verifyIdToken` API and the installed SDK's source path to its signing-certificate/JWT verification logic; live Google connectivity and deployed credentials were not tested.

## Security notes

- **Configuration boundary:** `ALLOWED_EMAIL_DOMAIN` is configurable. The audited effective value is `navgurukul.org`; deployments must not override it if the strict organization-domain requirement is to remain fixed. `REQUIRE_HOSTED_DOMAIN` is false by default, but verified-email domain validation still runs.
- **Documentation drift:** `README.md:32` still says unregistered users receive 403, while the audited implementation now auto-registers valid allowed-domain users as required here. The README authentication contract should be reconciled separately.
- **Token response:** the JWT is returned in JSON as well as an HttpOnly cookie (`src/controllers/auth.controller.js:35`). This supports the documented Bearer-token flow, but frontend code should avoid persistent browser storage for that token where cookie authentication is sufficient.
- **Deployment:** the source defaults production cookies to `Secure` and `SameSite=None`; the actual Render environment variables were not inspected. A production `COOKIE_SAME_SITE` override can change the default.

## Final result

**YES**

