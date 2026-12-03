# Backend API Audit Report

## Scope and method

- The only API contract found in the repository is the endpoint/workflow documentation in `README.md`; no separate OpenAPI specification or API Contract document was found.
- The README endpoint section was used as the contract baseline. The README says unknown Google accounts must receive `403` (`README.md:32`), and says both Mentors and Admins may mark attendance (`README.md:100`).
- Routes are mounted below `/api` in `src/app.js:35` and `src/routes/index.js:4-17`. There are 63 registered `/api` route-method combinations, plus `GET /health` (`src/app.js:33`).
- Route declarations, middleware, validators, controllers, and relevant service code were inspected. No application source files were changed.
- `npm test` passed: 54/54. These are unit/controller tests and use mocked Mongoose models; no isolated MongoDB integration environment or full endpoint integration suite is configured in the inspected tests.
- `GET /health` was invoked directly and returned HTTP 200 with `{"status":"ok",...}`.
- Under the requested strict rule, database-backed endpoints without safe, isolated end-to-end verification are **Not Verified**, not presumed working. Existing tests for profile routes use a mocked User model and do not verify persistence against MongoDB.

## Final counts

| Metric | Count |
|---|---:|
| Total API endpoints checked (63 `/api` routes + `/health`) | 64 |
| Total Working Endpoints | 1 |
| Total Failed Endpoints | 63 |
| Total Missing Endpoints | 0 |
| Total Incorrect Endpoints | 2 |
| Total Not Verified Endpoints | 61 |

No endpoint documented in the README was found to be absent from route registration. `PATCH /api/users/me` is implemented, but is not documented in the README and therefore cannot be checked against that contract.

## Confirmed incorrect endpoints

### `POST /api/auth/google` — Critical

`src/services/auth.service.js:69-88` creates a new active `student` account when a verified organization-domain Google identity does not match an existing account. The documented behavior is to reject an unregistered account with `403` (`README.md:32`). This permits self-registration contrary to the documented administrator-managed registration workflow.

### `POST /api/attendance` — Contract mismatch

The README says Mentors and Admins may submit attendance (`README.md:100`), while `src/routes/misc.routes.js:11` authorizes only `admin`. A prior explicit product instruction in the conversation says only Admin should mark attendance, and the implementation follows that instruction. This finding is a README contract/documentation conflict; it does not assert that the current Admin-only behavior violates that later product instruction.

## Endpoint inventory

Status definitions: **Working** = directly invoked successfully; **Incorrect** = confirmed mismatch/defect; **Not Verified** = present in source but the endpoint’s required runtime/data behavior was not verified against an isolated database and/or its contract is not documented.

| Resource | Registered endpoint(s) | Status |
|---|---|---|
| Health | `GET /health` | Working |
| Auth | `POST /api/auth/google` | Incorrect |
| Auth | `POST /api/auth/logout`; `GET /api/auth/me` | Not Verified |
| Profile | `PATCH /api/users/me` | Not Verified — implemented but absent from README contract |
| Goals | `POST /api/goals`; `GET /api/goals`; `GET /api/goals/:id`; `PUT /api/goals/:id`; `DELETE /api/goals/:id`; `POST /api/goals/:id/submit`; `POST /api/goals/:id/start`; `POST /api/goals/:id/mentor-review`; `POST /api/goals/:id/super-mentor-review`; `POST /api/goals/:id/complete` | Not Verified |
| Reflections | `POST /api/reflections`; `GET /api/reflections`; `GET /api/reflections/:id`; `PUT /api/reflections/:id`; `POST /api/reflections/:id/mentor-feedback`; `POST /api/reflections/:id/super-mentor-feedback` | Not Verified |
| Ratings | `POST /api/ratings`; `GET /api/ratings`; `POST /api/mentor-ratings`; `GET /api/mentor-ratings` | Not Verified |
| Assignments | `POST /api/assignments/student-mentor`; `POST /api/assignments/mentor-supermentor`; `GET /api/assignments/me`; `GET /api/assignments`; `GET /api/assignments/history`; `PUT /api/assignments/:id` | Not Verified |
| Leaves | `POST /api/leaves`; `GET /api/leaves`; `GET /api/leaves/:id`; `POST /api/leaves/:id/mentor-review`; `POST /api/leaves/:id/super-mentor-review`; `POST /api/leaves/:id/cancel` | Not Verified |
| Attendance | `POST /api/attendance` | Incorrect — README role mismatch |
| Attendance | `GET /api/attendance` | Not Verified |
| Notifications | `GET /api/notifications`; `PATCH /api/notifications/read-all`; `PATCH /api/notifications/:id/read` | Not Verified |
| Dashboards | `GET /api/dashboard/student`; `GET /api/dashboard/mentor`; `GET /api/dashboard/super-mentor`; `GET /api/dashboard/admin` | Not Verified |
| Reports | `GET /api/reports/:type` | Not Verified |
| Files | `GET /api/files/:filename` | Not Verified |
| People | `GET /api/people`; `GET /api/people/:id` | Not Verified |
| Admin | `POST /api/admin/users`; `GET /api/admin/users`; `PUT /api/admin/users/:id`; `PATCH /api/admin/users/:id/status`; `PATCH /api/admin/users/:id/role`; `GET /api/admin/dashboard`; `GET /api/admin/goals`; `POST /api/admin/goals/:id/review`; `GET /api/admin/leaves`; `GET /api/admin/reports`; `GET /api/admin/reports/:type`; `GET /api/admin/settings`; `PUT /api/admin/settings/:key`; `GET /api/admin/audit-logs` | Not Verified |

## Verification limitations

- The registered route inventory and authorization declarations are statically present, but that alone does not verify each endpoint’s MongoDB-backed response, persistence, transaction behavior, upload behavior, or complete role/workflow behavior.
- No live write or request was sent to a configured application database because the project tests do not provide an isolated seeded integration database.
- Google token verification/login was not exercised with a real or test Google identity.
- The README and the prior explicit attendance-role instruction disagree. The documented contract needs to be reconciled before that endpoint can be considered contract-conformant.
- File download authorization is present in source, including a synchronous Super Mentor scope check; actual file retrieval and database-backed owner lookup were not exercised end-to-end.
- Therefore this audit does not claim that all endpoints are working.

## Final status

**FINAL STATUS: NO**

