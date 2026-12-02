# QuizMap AI — Backend

Pure Node.js REST API. **No npm install needed** — only Node.js built-ins are used.

## Run

```bash
node server.js
```

Starts on **http://localhost:3000**.

## Seed / Reset Demo Data

```bash
node src/seed.js
```

Writes fresh demo data to `data/db.json`.

## Test

```bash
node --test
```

All 19 tests should pass.

---

## API Endpoints

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /api/auth/classes | — | List classes available for student registration |
| POST | /api/auth/register | — | Register a new student account, returns JWT cookie |
| POST | /api/auth/login | — | Login, returns JWT cookie |
| POST | /api/auth/logout | any | Clear session |
| GET | /api/auth/me | any | Current authenticated user |
| POST | /api/auth/forgot | — | Request password reset (logged for Admin) |
| GET | /api/student/assessments | student | List assigned assessments |
| POST | /api/assessments/:id/start | student | Start or resume assessment |
| POST | /api/attempts/:id/submit | student | Submit answers |
| GET | /api/student/attempts/:id | student | Attempt results & feedback |
| GET | /api/student/profile | student | Learning profile + history |
| GET | /api/teacher/classes | teacher | Teacher's assigned classes |
| GET | /api/teacher/classes/:id/results | teacher | Class results heatmap |
| GET | /api/teacher/classes/:id/students/:sid | teacher | Student detail + flags |
| PATCH | /api/teacher/flags/:id | teacher | Confirm/override flag |
| PATCH | /api/teacher/recommendations/:id | teacher | Approve/edit recommendation |
| GET | /api/teacher/classes/:id/compare | teacher | Pre/Post Hake gain |
| GET | /api/teacher/classes/:id/export.csv | teacher | CSV export |
| GET | /api/competencies | any | Competency map & misconception taxonomy |
| GET | /api/items | teacher,admin | List item bank & assessments |
| POST | /api/items | teacher,admin | Create item |
| PUT | /api/items/:id | teacher,admin | Update item |
| DELETE | /api/items/:id | teacher,admin | Delete item (unlocked assessments only) |
| POST | /api/assessments | teacher,admin | Create assessment |
| PATCH | /api/assessments/:id/status | teacher,admin | Open or close assessment |
| GET | /api/admin/users | admin | List users & classes |
| POST | /api/admin/users | admin | Create user |
| PATCH | /api/admin/users/:id | admin | Update user |
| POST | /api/admin/users/:id/status | admin | Deactivate / reactivate user |
| POST | /api/admin/users/:id/reset-password | admin | Reset user password |
| GET | /api/admin/audit | admin | Audit log |
| GET | /api/admin/system | admin | System config & AI breaker status |
| POST | /api/admin/system/ai-mode | admin | Update AI mode (`mock`, `outage`, `gemini`) |
| POST | /api/admin/reset-demo | admin | Reset to demo data |

## Architecture Notes

- Auth: JWT signed with `JWT_SECRET` env var (random per boot if omitted). Token stored in HTTP-only, `SameSite=Lax` cookie.
- Storage: **Supabase PostgreSQL** (`supabase/migrations/001_initial_schema.sql`) via PostgREST when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set in `.env`; falls back to `data/db.json` when unset or during isolated `node --test` runs.
- CORS: Configured for `http://localhost:5173` (Vite dev) and production origin.
