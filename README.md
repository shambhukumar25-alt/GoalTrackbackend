# GoalTrack Backend

REST API for the Student Goal Setting & Mentorship Management Platform.
Node.js · Express 4 · MongoDB/Mongoose · Google ID-token auth · JWT (httpOnly cookie) · Zod validation.

## Quick start
```bash
cp .env.example .env          # fill in values
npm install
INITIAL_ADMIN_EMAIL=you@navgurukul.org npm run seed:admin   # one-time, creates first admin (only if none exists)
npm run dev                   # http://localhost:5000/health
```
Required env: `PORT MONGODB_URI GOOGLE_CLIENT_ID JWT_SECRET (>=32 chars) FRONTEND_URL NODE_ENV`.
Optional: see `.env.example`.

## Response format
```json
{ "success": true,  "message": "…", "data": {…}, "meta": { "page":1,"limit":20,"total":57,"totalPages":3 } }
{ "success": false, "message": "Validation failed", "errors": [{ "path":"title","message":"Required" }] }
```
Status codes: 200/201 ok · 400 validation · 401 unauthenticated · 403 forbidden · 404 not found (also used to hide records outside your scope) · 409 state conflict/duplicate · 413 file too large · 429 rate limited.

## Authentication
1. Frontend obtains a Google **ID token** (Google Identity Services) and calls:
```http
POST /api/auth/google
Content-Type: application/json

{ "idToken": "<GOOGLE_ID_TOKEN>" }
```
2. Server verifies signature, audience (`GOOGLE_CLIENT_ID`), issuer, expiry, `email_verified === true`, and the **exact** domain `@navgurukul.org`.
3. User is located by Google `sub`. Unregistered → 403. Inactive → 403.
   *Admin-created users have no `googleId` yet; on their first successful login the verified `sub` is bound to the user with that exact email (never to a different, already-bound account).*
4. A JWT (`sub` = Mongo user id only; **role is always re-read from the DB**) is set as an `httpOnly`, `Secure` (prod), `SameSite=None` (prod, cross-site) cookie and also returned in the body (usable as `Authorization: Bearer`).

Frontend must send `credentials: 'include'` (fetch) / `withCredentials: true` (axios).
`GET /api/auth/me` · `POST /api/auth/logout`. Auth responses use `private, no-store, no-cache` headers so browser revalidation cannot turn a session check into `304 Not Modified`.
For local Google sign-in, add `http://localhost:5173` under the OAuth client's **Authorized JavaScript origins** and ensure frontend `VITE_GOOGLE_CLIENT_ID` matches backend `GOOGLE_CLIENT_ID`.

> **Workspace membership:** a domain check only proves the email suffix. Set `REQUIRE_HOSTED_DOMAIN=true` to additionally require Google's `hd` claim to equal the domain (proves Workspace account). Registration by an admin remains the real allow-list.

## Roles & access model
| Role | Scope |
|---|---|
| student | own records only |
| mentor | students with an **active** student→mentor assignment |
| superMentor | students of mentors with an **active** mentor→superMentor assignment |
| admin | everything; also approves Super Mentor-owned goals |

Scope is computed from live assignments on every request; records outside scope return 404.

## Endpoints
**Auth** `POST /api/auth/google` · `POST /api/auth/logout` · `GET /api/auth/me`

**Goals** (students, mentors, and Super Mentors create their own goals; their assigned reviewers approve)
| | |
|---|---|
| `POST /api/goals` | student, mentor, or Super Mentor – create own draft |
| `GET /api/goals?status=&studentId=&ownerRole=&category=&priority=&search=&page=&limit=` | scoped list (reviewers do not see other users' drafts; owners see their own) |
| `GET /api/goals/:id` | goal + full review history |
| `PUT /api/goals/:id` | owner – edit own `draft`, `mentor_rejected`, or `rejected` goal |
| `DELETE /api/goals/:id` | owner – delete own draft only; goals with review history are retained |
| `POST /api/goals/:id/submit` | student (`draft`, `mentor_rejected`, `rejected`) → mentor; mentor (`draft`, `rejected`) → assigned Super Mentor; Super Mentor (`draft`, `rejected`) → active admins |
| `POST /api/goals/:id/mentor-review` | mentor – `approve` \| `reject` \| `request_changes` \| `verify_completion` \| `reject_completion` |
| `POST /api/goals/:id/super-mentor-review` | Super Mentor – approve/reject/request changes; also verifies mentor-owned goal completion |
| `POST /api/admin/goals/:id/review` | Admin – approve/reject/request changes for Super Mentor-owned goals and verify/reject their completion |
| `POST /api/goals/:id/start` | owner – `approved` → `in_progress` |
| `POST /api/goals/:id/complete` | owner – multipart (`completionDescription`, `whatILearned`, `supportingLink`, file `attachment`) |

Student workflow: `draft → pending_mentor_approval → (mentor approve) mentor_approved → pending_super_mentor_approval → (final approve) approved → in_progress → [student complete → mentor verifies] → completed`.
Mentor workflow: `draft → pending_super_mentor_approval → (assigned Super Mentor approves) approved → in_progress → [mentor completes → Super Mentor verifies] → completed`.
Super Mentor workflow: `draft → pending_admin_approval → (admin approves) approved → in_progress → [Super Mentor completes → admin verifies] → completed`. Rejection does not delete review history or comments. The owner may edit a `mentor_rejected` or `rejected` goal and resubmit it; resubmission returns it to the correct reviewer queue for that owner's role. Request-changes returns the goal to `draft`, preserving comments in `GoalReview` and `statusHistory`.
The API accepts `comment` or `comments`; `reason` remains supported for request-changes clients. Mentor rejection → `mentor_rejected`; Super Mentor/Admin rejection → `rejected`. Rejection and request-changes require a reason or comment. Only the goal owner can edit, and edits remain blocked while a goal is pending review, approved, in progress, or completed. **Completion is separate from approval**: student completion is verified by the assigned mentor; mentor-owned goal completion is verified by the mentor's assigned Super Mentor.

```http
POST /api/goals/66f…/mentor-review
{ "action": "reject", "reason": "Scope is too broad; narrow to one module." }
```

**Reflections** `POST/GET /api/reflections` · `GET/PUT /api/reflections/:id` · `POST /:id/mentor-feedback` · `POST /:id/super-mentor-feedback` (`{ "comments": "…" }`). One per student per day (unique index); `date` defaults to today.

**Ratings** (separate per type, never combined) `POST/GET /api/ratings` (`student_self` by the student, `mentor` by assigned mentor, `super_mentor` by assigned super mentor) · `POST/GET /api/mentor-ratings` (super mentor rates only mentors assigned to them; `overallRating` defaults to the average of the six criteria).

**Assignments** (admin writes)
```http
POST /api/assignments/student-mentor     { "studentId":"…","mentorId":"…","replace":false }
POST /api/assignments/mentor-supermentor { "mentorId":"…","superMentorId":"…","replace":true }
GET  /api/assignments            # active, role-scoped
GET  /api/assignments/history    # all incl. ended
GET  /api/assignments/me         # current mentor / super mentor for the signed-in user
PUT  /api/assignments/:id        { "status":"ended" }
```
Partial unique indexes enforce one active mentor per student and one active super mentor per mentor. Re-assigning (`replace:true`) ends the old record (kept as history) and creates a new one in one transaction. An active mentor-super-mentor assignment cannot be ended while that mentor still has active student assignments; reassign or end those first.

**People** `GET /api/people?role=student|mentor` · `GET /api/people/:id` – only returns users in the authenticated mentor/super-mentor assignment scope. Administrative user management remains under `/api/admin/*`.

**Leaves** `POST /api/leaves` (multipart: `leaveType,startDate,endDate,reason,additionalDetails`, file `document`) · `GET /api/leaves` · `GET /api/leaves/:id` · `POST /:id/mentor-review` · `POST /:id/super-mentor-review` (`{action:"approve"|"reject", reason}`) · `POST /:id/cancel`.
Attendance is synced automatically: `pending_leave` on submit → `approved_leave` on final approval → removed on rejection/cancel. Approved leave is distinct from `absent`.

**Attendance** `POST /api/attendance` (mentor/admin: `{entries:[{studentId,date,status:"present|absent|holiday",remarks}]}`) · `GET /api/attendance`. Leave-driven statuses can't be set manually. Unique per student+date.

**Notifications** `GET /api/notifications?unread=true` · `PATCH /api/notifications/:id/read` · `PATCH /api/notifications/read-all`

**Dashboards** `GET /api/dashboard/{student|mentor|super-mentor|admin}`

**Reports** `GET /api/reports/:type?period=daily|weekly|monthly&from=&to=&studentId=&mentorId=`
types: `overview, goal-completion, reflections, student-ratings, mentor-performance, leaves, attendance, assignment-history`. Always role-scoped; `studentId` outside your scope → 403.

Dashboard and report results use Redis when `REDIS_URL` is configured, with a process-local fallback, for up to 45 seconds. Cache keys are isolated by user, role, report type, and query; user IDs are hashed in Redis keys. Authentication and private user responses are not cached. With Redis connected, successful API writes invalidate Redis entries across instances. If Redis is unavailable, the API uses its process-local cache, so other instances may retain fallback entries until their TTL expires.

For local development, run Redis locally and set `REDIS_URL=redis://localhost:6379` in `.env`. In production, set `REDIS_URL` to the private Redis connection URL in the hosting provider's environment settings. Redis is optional; the API starts and serves requests if it is unavailable.

**Files** `GET /api/files/:filename` – authenticated, scope-checked download.

**Admin** (all admin-only) `POST/GET /api/admin/users` · `PUT /users/:id` · `PATCH /users/:id/status` · `PATCH /users/:id/role` · `GET /dashboard` · `GET /goals` · `GET /leaves` · `GET /reports[/:type]` · `GET|PUT /settings[/:key]` · `GET /audit-logs`
```http
POST /api/admin/users
{ "name":"Asha Rao","email":"asha@navgurukul.org","role":"mentor" }
```
Guards: can't change your own role/status, can't remove the last active admin, role change blocked while the user has active assignments.

**Audit logs** are written (in the same transaction as the change) for user creation, role changes, (de)activation, assignment changes, goal submissions/reviews/completion submissions and verification, leave reviews, attendance changes, and settings.

## Security summary
Google token verification · exact domain check · JWT HS256 pinned alg/iss/aud, user re-loaded each request (deactivation is immediate) · RBAC + ownership + assignment scoping in services · Zod validation with unknown-key stripping (no mass assignment) · `$`-key/dot-key sanitiser · Helmet · strict CORS allow-list with credentials · Origin check on unsafe methods (CSRF defence for cookie auth) · global + login rate limits · uploads: allow-listed MIME, magic-byte check, random filenames, size cap, served only through the authenticated route · centralised error handler that hides internals in production · Mongo transactions for multi-document changes.

## Deployment (Render + Atlas)
1. Atlas: create a cluster (replica set → transactions work), a DB user, and allow Render's egress IPs (or `0.0.0.0/0` with a strong password).
2. Render: New → Blueprint from this repo (`render.yaml`) or a Web Service (`npm ci` / `npm start`, health check `/health`). Set `MONGODB_URI`, `GOOGLE_CLIENT_ID`, `FRONTEND_URL` (exact origin, no trailing slash); `JWT_SECRET` is auto-generated; `NODE_ENV=production`.
3. Uploads need a persistent disk (included in `render.yaml`, mounted at `/var/data`) or swap `middleware/upload.js` for S3/GCS storage.
4. Run the admin bootstrap once from a Render shell: `INITIAL_ADMIN_EMAIL=… npm run seed:admin`.
5. In Google Cloud Console add the frontend origin to the OAuth client's *Authorized JavaScript origins*.
HTTPS is terminated by Render; the app trusts the proxy so `Secure` cookies work.

## Design notes / assumptions
- `GOAL_STATUS` has no "changes requested" state, so *request changes* returns the goal to `draft` and records the request in `GoalReview`.
- Goal `estimatedTime` is a free-text string (e.g. "2 weeks"); change to Number in `models/Goal.js` if the frontend sends hours.
- Extra endpoints beyond the brief (needed by the models): `/api/ratings`, `/api/mentor-ratings`, `/api/attendance`, `/api/notifications`, `/api/goals/:id/start`, `/api/files/:filename`, `/api/admin/settings`, `/api/admin/audit-logs`.
- "Today" uses `UTC_OFFSET_MINUTES` (default 330 = IST). Dates are stored as UTC midnight.
- On a standalone dev `mongod` (no replica set) transactions silently fall back to non-transactional mode; this fallback is disabled in production.
- Run focused backend regression tests with `npm test`. The suite covers authorization scope and workflow guards without requiring a live MongoDB; database integration workflows should still be smoke-tested against a replica-set MongoDB before deployment.
