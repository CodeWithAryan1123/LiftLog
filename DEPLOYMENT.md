# Deployment Guide (Vercel + Render)

## 1) Deploy backend to Render

Create a new **Web Service** in Render and point it to this repository.

Use these settings:

- Root Directory: `server`
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/api/ready`

Set backend environment variables in Render:

- `NODE_ENV=production`
- `DATABASE_URL=<your_postgresql_connection_string>`
- `JWT_SECRET=<a_strong_random_secret>`
- `FRONTEND_URLS=https://<your-vercel-domain>`
- `OPENAI_API_KEY=<server-side provider key>`
- `OPENAI_MODEL=gpt-4o-mini` (optional; defaults to `gpt-4o-mini`)
- `OPENAI_BASE_URL=https://api.openai.com/v1` (optional; supports compatible providers)

The **AI Coach** tab shows recorded workout metrics even without a provider key.
Generated coaching is enabled only when `OPENAI_API_KEY` is set in the Render
service environment. Keep the key on Render; never add it to Vercel, source
control, or a `VITE_` variable. A signed-in user can check availability through
`GET /api/ai-analysis/status`. On request, LiftLog sends a bounded summary of
calculated workout metrics and any saved training profile fields to the
configured provider; raw set entries remain on the LiftLog server. The server limits generation to six requests per user per
hour and caps each provider request at 500 output tokens and 20 seconds.

If you add a custom frontend domain, include both origins in `FRONTEND_URLS` separated by commas:

`FRONTEND_URLS=https://app.example.com,https://your-project.vercel.app`

After deploy, copy your Render backend URL, for example:

`https://gymlog-api.onrender.com`

## 2) Deploy frontend to Vercel

Import this repository into Vercel and deploy the repository root.

Set frontend environment variable in Vercel:

- `VITE_API_URL=https://<your-render-service>.onrender.com`

Then redeploy frontend.

## 3) Verify

- Open frontend on Vercel.
- Sign up/login.
- Confirm requests hit Render (`/api/auth/*`, `/api/workouts/*`).
- Confirm the public domain serves the intended release: inspect the
  `data-liftlog-release` attribute on the HTML element and compare it with
  `release` from the backend `/api/health` response and the Git commit.
- Confirm the backend `/api/ready` returns `{"status":"ready"}`.
- Confirm the session persists after a reload, and add/edit/remove a test set
  in a disposable account. The older whole-day POST now returns 410.
- Verify that the public production domain, rather than only a preview URL,
  points to the new frontend build.

## Notes

- `vercel.json` is included for SPA route fallback.
- `render.yaml` is included for Render blueprint-based setup.
- Production auth cookie is configured with `SameSite=None; Secure` so Vercel <-> Render credentials work.

## Performance timing diagnostics

The backend emits redacted timing records to Render logs:

- `server_ready` measures process startup through `listen`.
- `database_init` measures startup database initialization.
- `request` measures authenticated and unauthenticated API request duration.
- `db_query` is emitted for queries at or above `SLOW_QUERY_THRESHOLD_MS`.

Set `SLOW_QUERY_THRESHOLD_MS=0` temporarily when collecting a complete query
timing sample. Restore the default threshold (100 ms) afterward to keep logs
lightweight. These records include only the SQL operation name, route path,
HTTP status, and durations; request bodies, tokens, user identifiers, and SQL
parameters are not logged.

For initial-load measurements, compare the first and subsequent requests for:

1. `/api/auth/me`
2. `/api/workouts/bootstrap`

Compare `server_ready` and `database_init` after a cold start with warm
requests. A large first-request delay with normal query timings indicates
Render startup or network latency rather than a PostgreSQL query bottleneck.
