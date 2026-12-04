# LiftLog — complete project audit and prioritized improvement report

**Audit date:** 4 December 2026 (Asia/Calcutta)
**Code snapshot:** commit `c05e199`
**Scope:** repository source, manifests, lockfiles, configuration, SQL, tests, generated production bundle, and local CPU fixture. No application source, dependencies, database records, or deployment were changed for this audit.

## 1. Executive summary

**Verdict: useful deployed student project; improve reliability before wider production use.** LiftLog provides a coherent daily workout logger, drop sets, history, PRs, progress charts, and optional AI explanations. Recent changes already fixed the earlier broken Edit flow, some metric errors, and ordinary simultaneous set additions. The older audit of `091f137` is obsolete; this report replaces it.

The main unresolved risks are a legacy whole-day write route that bypasses the new transaction, unfinished inputs that can be lost on fast close, insufficient automated coverage of the workout API, and an unmeasured production loading path. A returning user waits for session verification and then workout bootstrap; an idle free API host could amplify that wait. This is a hypothesis until production timing is captured.

**Overall engineering score: 55/100** across thirteen evaluated dimensions; production performance is unscored because a live waterfall and API timings were unavailable. **Five code-confirmed functional defects/contract failures** are catalogued in section 17. **Security review counts: 0 critical, 1 high, 1 medium, 0 low** code-confirmed weaknesses; this is not a penetration-test clearance. The core improvement roadmap is roughly **134–234 developer hours** for one maintainer, including focused tests; choose tasks by priority, not as a requirement to implement everything.

### Top ten actions

1. Confirm which frontend build the public domain actually serves and compare it with the API release.
2. Measure cold and warm navigation → auth → bootstrap → usable workout view.
3. Retire or protect the old whole-day write API.
4. Fix draft hydration and close-before-save loss.
5. Add PostgreSQL concurrency and idempotent-retry regression tests.
6. Give sets stable IDs/revisions and preserve operation IDs across retries.
7. Validate real calendar dates and bound workout payloads.
8. Move startup DDL to migrations and make database readiness observable.
9. Verify PostgreSQL certificates in production and define session revocation.
10. Add export/restore and then templates and fast set entry.

## 2. Current project overview

LiftLog is a React 19 single-page app built by Vite 8, with an Express 4 API and PostgreSQL through `pg`. It stores a workout as one row per **user and calendar date**; exercises, sets, and drop stages are nested JSONB. It does not persist a separate started/completed session, duration, rest interval, bodyweight record, or AI analysis. PRs and analytics are recomputed from workout data. AI generation is user-initiated and sends selected history and preferences to a configurable provider.

The project has separate frontend and backend npm manifests and lockfiles. The frontend is configured for Vercel, the API for Render, and the database is supplied through `DATABASE_URL`. Exact live hosting tier, database size, number of users, and active public deployment version were not verified here.

## 3. Repository structure

| Location | Responsibility | Audit note |
|---|---|---|
| `src/main.jsx`, `src/App.jsx` | React root, auth gate, lazy dashboard | Optional Vercel telemetry loads at idle |
| `src/WorkoutDashboard.jsx` | Selected date, tab, history, opening logger | Core UI orchestration and bootstrap request |
| `src/components/*.jsx` and CSS | Login, calendar, exercise selection, logger, PRs, charts, coach | Logger is over 800 lines; analytics embeds coach |
| `src/context/AuthContext.jsx` | Local token, cookie session restore, login/logout | Dual session transport |
| `src/utils/storage.js`, `api.js`, `streak.js` | HTTP adapter, drafts, set mutations, streak | In-flight GET sharing; legacy day writer remains exported |
| `server/index.js`, `middleware/*` | Express composition, CORS, auth, logs, timings | Health is process-only |
| `server/routes/*` | Auth, workouts, profile, analytics, AI | SQL and HTTP handling mostly colocated |
| `server/services/*` | AI context, analysis, profile validation | Context imports metrics from a route module |
| `server/db.js` | Pool and startup schema DDL | Six tables, no versioned migrations |
| `server/test/*` | Thirteen Node tests | No committed API/DB or browser suite |
| `render.yaml`, `vercel.json`, `DEPLOYMENT.md` | Deployment setup | No CI workflow or restore runbook found |

Generated `dist`, `node_modules`, and binary assets were excluded from source review; build output sizes were measured. There is no application router: the dashboard uses in-memory tab/date state, so refresh loses the selected view.

## 4. System architecture diagrams

### Overall system

```mermaid
flowchart LR
  Browser["Browser: React/Vite"] -->|HTTPS, cookie and bearer| API["Express API"]
  API -->|parameterized SQL| DB[(PostgreSQL)]
  API -->|optional analysis request| AI["AI provider"]
  Browser -->|static assets| CDN["Vercel CDN"]
```

### Authentication

```mermaid
sequenceDiagram
  participant U as User
  participant C as React/AuthContext
  participant A as Express/auth
  participant D as PostgreSQL
  U->>C: Sign up or log in
  C->>A: POST credentials
  A->>D: Select user / verify bcrypt hash
  A-->>C: Signed 30-day JWT + HttpOnly cookie
  C->>C: Also store bearer token locally
  C->>A: GET /api/auth/me on restore
  A->>A: Verify JWT
  A->>D: Read user by decoded ID
  A-->>C: User or error
```

### Workout creation and update

```mermaid
sequenceDiagram
  participant U as User
  participant C as WorkoutLogger/storage
  participant W as POST /workouts/:date/sets
  participant D as PostgreSQL
  U->>C: Enter set and save
  C->>W: action, set, operationId
  W->>D: BEGIN + day advisory lock
  W->>D: Check operationId; read current day
  W->>W: Apply and validate set
  W->>D: Upsert day and operation result; COMMIT
  W-->>C: Authoritative exercises array
  C->>C: Refresh day, dates, and PR view
```

### Frontend communication

```mermaid
flowchart TD
  App["App/AuthProvider"] -->|GET /auth/me| Session["Session gate"]
  Session --> Dashboard["WorkoutDashboard"]
  Dashboard -->|GET /workouts/bootstrap| History["Day + all dates"]
  Dashboard --> Logger["Lazy WorkoutLogger"]
  Dashboard --> PR["Lazy PRTracker"]
  Dashboard --> Analytics["Lazy AnalyticsDashboard"]
  Logger -->|GET/PUT/DELETE drafts| API["Express"]
  Logger -->|POST set mutation| API
  PR -->|GET /workouts/prs| API
  Analytics -->|GET /analytics and /ai-context| API
```

### Database entities as implemented

```mermaid
erDiagram
  users ||--o{ workouts : owns
  users ||--o| workout_profiles : has
  users ||--o{ workout_drafts : saves
  users ||--o{ workout_mutations : records
  users { uuid id PK
          string email UK
          string password_hash }
  workouts { uuid id PK
             uuid user_id FK
             date date
             jsonb exercises }
  workout_profiles { uuid user_id PK,FK
                     int training_days_per_week
                     text_array training_goals }
  workout_drafts { uuid user_id FK
                   date date
                   string exercise_name
                   jsonb draft }
  workout_mutations { uuid user_id FK
                      uuid operation_id PK
                      jsonb result }
```

Exercise, set, and drop stage are JSON objects, **not** separate database tables; PR and AI output have no stored entity.

### AI insight generation

```mermaid
flowchart LR
  Click["Generate click"] --> Route["POST /api/ai-analysis"]
  Route --> Context["getWorkoutContext"]
  Context --> Workouts[(Owner-scoped workouts)]
  Context --> Profile[(Optional profile)]
  Context --> Metrics["Deterministic metrics"]
  Metrics --> Prompt["Selected context + system prompt"]
  Prompt --> Provider["AI provider"]
  Provider --> Parser["JSON shape check"]
  Parser --> UI["Analysis plus context"]
```

## 5. Technology stack and architecture judgment

The stack is appropriately small. React local state plus one auth context is sufficient; adding Redux, Redis, a queue, or microservices now would create more operations work than value. Parameterized PostgreSQL queries and one deployable API suit the current scale. JSONB makes the daily form easy to persist, but forces full-row writes and repeated JSON expansion for PRs and analytics. Normalize sets only after the data contract and representative query timings justify it.

The current separation is acceptable for a student full-stack project, with two coupling problems to address incrementally: route handlers contain persistence and domain changes together (`server/routes/workouts.js:276-466`), and `server/services/workoutContext.js:1` imports calculation helpers from a route file. Move shared metrics into a pure service module and move write rules into tested domain functions. Avoid a repository-wide TypeScript rewrite; enable `checkJs`/JSDoc on critical modules or migrate the mutation contract first.

## 6. Existing feature inventory

| Capability | Status and evidence | Limit |
|---|---|---|
| Sign up, login, restore, logout | Implemented; `server/routes/auth.js:40-132`, `AuthContext.jsx` | Logout does not revoke bearer JWT |
| Calendar and historic date selection | Implemented; `Calendar.jsx:10-84` | No URL deep link; view month starts at today |
| Exercise catalog and muscle selection | Implemented; `src/data/exercises.js`, `BodyPartSelector.jsx` | Fixed catalog, no user-defined exercise |
| Normal, drop, edit, remove sets | Implemented; `WorkoutLogger.jsx:190-442` | No stable set ID; draft edge cases |
| Drafts across refresh | Server-backed; `workouts.js:128-175` | Last unsaved keystroke can be lost |
| PRs | Derived from stages; `workouts.js:214-273` | Ranking has no deterministic date tie-break |
| Streak | Implemented; `streak.js` | Assumes Sunday rest, no user schedule |
| Analytics | Weekly, monthly, all time; `analytics.js:146-234` | Partial windows/timezone semantics |
| AI coach | Context and optional generated summary; `aiContext.js`, `aiAnalysis.js` | Provider quality, latency, cost unmeasured |
| Training profile | GET/PUT backend; `profile.js` | No normal frontend editor |
| Export/import, templates, offline sync, rest timer | Not implemented | Feature candidates, not bugs |

## 7. Frontend audit

`App.jsx:6-24` lazy-loads the dashboard and gates it on authenticated identity. `WorkoutDashboard.jsx:12-14` lazy-loads logger, PRs, and analytics. These are useful, already implemented optimizations. The biggest initial user delay is more likely network sequencing: `AuthContext.jsx:56-83` performs `/auth/me`, then the mounted dashboard calls `/workouts/bootstrap` (`WorkoutDashboard.jsx:47-84`). The UI has retry on temporary session failure. It currently waits up to 30 seconds before that path reports failure.

`WorkoutLogger.jsx` mixes fetching PRs, draft hydration, debounced writes, units, normal/drop edits, errors, and a long JSX tree. Split into a draft hook, pure unit/validation helpers, and set/stage editor components after writing behavior tests. `WorkoutLogger.jsx:47-65` refetches all PRs when `dayWorkouts` identity changes. Editing or deleting a set also fetches the day first (`storage.js:117-145`), adding a round trip. Stable IDs and a revision returned by bootstrap would let one conditional edit request replace this.

The draft GET can resolve after typing and overwrite newer local input (`WorkoutLogger.jsx:67-96`). The save timer is cleared on close (`:98-132`). The client queues draft requests within one tab (`storage.js:98-110`), but there is no cross-tab/device version or “Saved” acknowledgement. Make hydration explicit, persist on close with a reliable strategy, and show pending/error status. Avoid assuming `sendBeacon` can perform an authenticated JSON PUT without design changes.

`Calendar.jsx:32-50` now uses keyboard-operable buttons and pressed state, fixing the earlier issue. Remaining UX work: restore the viewed month from selectedDate, give date loading/error/empty states distinct presentations, make lazy chunk failures recoverable, and ensure modal focus trapping/return focus (source review only; no current screen-reader test). Local state is enough for tabs, though URL state would make refresh and back/forward predictable. No measured React render hot spot was found; use Profiler before adding broad memoization.

## 8. Backend audit and complete API inventory

All routes below are mounted at `/api` in `server/index.js:38-43`. `Y` means server-side JWT middleware, not only a React gate. Responses are JSON; most errors have `error` and some have `code`. Dates are expected as `YYYY-MM-DD`, months as `YYYY-MM`.

| Method/path | Auth | Input | Success shape/purpose | Issue or improvement |
|---|---|---|---|---|
| GET `/health` | N | None | `{status,release}` | Add DB readiness and dynamic build ID |
| POST `/auth/signup` | N | name,email,password | 201 `{token,user}` + cookie | Schema/type validation; duplicate race mapping |
| POST `/auth/login` | N | email,password | `{token,user}` + cookie | Rate budget 100/15min; session policy |
| POST `/auth/logout` | N | None | `{success}` | Cookie clear only; bearer remains valid |
| GET `/auth/me` | Y | None | `{id,name,email}` | Include stable auth error codes |
| GET `/workouts/bootstrap` | Y | date,month query | `{workout,monthDates,allDates}` | All dates transfer; real date not checked |
| GET `/workouts/drafts/:date/:exerciseName` | Y | path | draft or null | Add version/updatedAt |
| PUT same draft path | Y | `{draft}` | saved draft | Cross-device last-writer-wins |
| DELETE same draft path | Y | path | `{success}` | Conditional delete on version |
| GET `/workouts/dates` | Y | optional month | date array | Limit/span pagination for growth |
| GET `/workouts/prs` | Y | None | exercise-name keyed PR map | Full JSON expansion; deterministic tie |
| POST `/workouts/:date/sets` | Y | action,exercise,set/index,expectedSet,operationId | updated day array | No stable set ID; client retry ID not preserved |
| GET `/workouts/:date` | Y | date | day array | Return revision alongside data |
| POST `/workouts/:date` | Y | whole exercises or one exercise | replacement day | Legacy lost-update path; protect/retire |
| GET `/analytics` | Y | range week/month/all | summary,progress,daily,muscles,exercises | Partial periods and growing scan |
| GET `/profile` | Y | None | sparse profile or null | UI missing |
| PUT `/profile` | Y | goal,level,split,days,goals | sparse profile | Omitted fields clear values; document PATCH semantics |
| GET `/ai-context` | Y | None | history, metrics, progression, profile | Large history response possible |
| POST `/ai-analysis` | Y | None | analysis, context, history | Bound duration/cost and output |

`server/index.js:24-35` configures credentialed CORS, JSON parsing, logs, and timing. Route handlers use repeated try/catch. Generic error middleware returns 500 for parser errors (`index.js:51-54`). Profile maps validation by checking message text (`profile.js:57-65`); use typed validation errors. Introduce stable error codes, request IDs, and 400/409/413/422 distinctions without breaking current clients. No API versioning or pagination is currently needed for the small day lookup; add bounded history reads as data grows.

## 9. PostgreSQL audit

`server/db.js:44-100` defines five tables. `users` has UUID PK and unique email. `workouts` has FK to users with cascade and unique `(user_id,date)`, which supports the principal day read. `workout_profiles` is one-to-one. Drafts have a composite owner/date/exercise key; mutation IDs are unique per owner. No dedicated exercise/set/PR/AI tables exist.

The extra `idx_workouts_user_date` duplicates the unique-pair index's key order; the owner-only index may also overlap its prefix. Do not remove either without `pg_stat_user_indexes` and `EXPLAIN ANALYZE` on real workloads. A generic JSONB GIN index will not automatically make “best set by exercise” cheap because the query expands each nested stage (`workouts.js:214-273`). A normalized set table or materialized summary is an option after measuring five-year histories. One pool has max 10 connections, 30-second idle, 10-second connect timeout (`db.js:10-18`); budget total connections across replicas.

Current domain integrity is mostly in JavaScript. There are no database CHECKs for `jsonb_typeof(exercises) = 'array'`, positive integral reps, profile training days, or draft size. The older full replacement API can write duplicate exercise names (`workouts.js:54-93,365-466`), while set edits use `find` on the first name. A migration should add revisions/IDs and backfill carefully after backup and duplicate analysis. `workout_mutations` stores a full result JSON on every set change without created time or retention (`db.js:90-96`); add a bounded deduplication window before it grows indefinitely.

Startup executes schema DDL on every boot (`db.js:44-103`), increasing startup work and making releases harder to review. Use numbered, forward-only migrations and backup/restore rehearsal. DATE is suitable for workout calendar days; TIMESTAMPTZ is suitable for events. Define a user training timezone before computing weekly boundaries. Account deletion at database level cascades, but there is no user-facing deletion flow or demonstrated backup retention policy.

**Scalable path:** retain one API and PostgreSQL, bound response sizes, create stable set IDs/revisions, use the existing owner/date index, benchmark PR/analytics queries, then add summaries or normalization only if measured p95/DB load warrants it. Thousands of registered users are plausible with this approach, but concurrency and history sizes determine real capacity; this audit did not load-test production.

## 10. Security and privacy audit

Backend ownership checks are visible: authenticated workout, profile, analytics, and AI routes use `req.userId` derived from a verified JWT (`middleware/auth.js:21-37`). Queries bind that owner with parameters. The public API does not accept an arbitrary user ID for workout reads or mutations. This is a positive design choice, but an adversarial two-account authorization test has not been executed. No SQL string interpolation of user input was found in reviewed queries. React text rendering reduces ordinary HTML injection risk; there is no dedicated CSP/security-header policy in the Express app.

| Severity | Finding | Evidence | Impact and repair |
|---|---|---|---|
| High, confirmed configuration weakness | Production DB TLS disables certificate verification | `server/db.js:17` | An attacker able to intercept DB traffic may impersonate the endpoint. Configure trusted CA/hostname validation and test staging connectivity. |
| Medium, confirmed session weakness | Logout clears the cookie but cannot revoke a 30-day bearer JWT kept in localStorage | `auth.js:10-29,116-120`; `AuthContext.jsx:14-25` | A copied token remains valid until expiry. Choose one transport; use short-lived access tokens plus rotation/revocation or server-side sessions. |

Other risks, **not counted as confirmed vulnerabilities**: credentialed cross-origin cookies use `SameSite=None` in production, so review CSRF for any cookie-authenticated state change; localStorage broadens token exposure if an XSS occurs; auth rate limiting is 100 attempts/15 minutes per IP and may be weak for a public login; production logger prints `req.originalUrl` and draft paths include exercise names (`middleware/logging.js:4-6`); no security-header middleware appears in `index.js`. Keep provider keys server-side (currently true), rotate secrets through hosting, and define account deletion/export and AI data notice. No secret value is reproduced here. An offline npm audit returned zero **cached** advisories in both manifests; it is not a current online vulnerability scan.

## 11. Fitness calculations and data integrity

A drop set of 40 kg × 6 plus 30 kg × 4 is **one set, ten reps, 360 kg·reps**. `analytics.js:46-72` sums stages rather than multiplying the parent aggregate. PR SQL chooses the greatest stage weight and then reps (`workouts.js:214-263`). The recently repaired progression path takes the best estimate per exercise per day (`analytics.js:96-119`); the old audit's first-set/last-set inconsistency is fixed. An estimate of 1RM is a formula, not a measured PR; label it accordingly.

Unresolved edge cases: all-time frequency returns zero for exactly one workout row because `periodDays` is set to zero (`analytics.js:186-204`); current partial week/month is compared with a whole prior period; server-local week boundaries can differ from a user's date; a fixed Sunday-rest streak (`streak.js`) may not match planned training days. Zero external load is useful for bodyweight work but yields zero weighted volume; show reps and training days alongside volume. Edits/deletes recompute PRs on next query, which is correct in principle. No completion/session duration state exists, so do not infer adherence or recovery.

`validateExercises` now rejects nonpositive or fractional reps (`workouts.js:54-93`), fixing a prior SQL cast problem. It still accepts empty-string weight as numeric zero and lacks count/length bounds. It does not prevent duplicate exercise names in full-day replacements. The client filters incomplete drop stages when saving (`WorkoutLogger.jsx:190-197`), so partially entered stages may disappear without explanation. Stable IDs and one canonical validation schema are more valuable than adding more charts.

## 12. AI integration audit

`server/services/workoutContext.js` loads owner-scoped workouts and optional profile, calculates history/progression, and passes selected fields through `analysisInput` (`workoutAnalysis.js:12-45`). Name and email are not selected for the provider input. Training dates, exercise names, goals, and recent workout data still leave the app on Generate; the UI should disclose this. The provider is configurable through server environment variables; the API key is not embedded in browser code.

The prompt asks the model to use only supplied metrics, avoid medical advice, and produce structured JSON. `parseAnalysis` verifies JSON shape and suggestion count but does not enforce its stated word limits or confirm factual grounding (`workoutAnalysis.js:49-87`). The provider fetch has no explicit abort timeout, token cap, or per-user generation quota (`:111-166`). Network errors can become generic 500; known provider 429/invalid responses receive named codes (`aiAnalysis.js:29-48`). One logged day qualifies, though that is too little for confident progression advice. No live recommendation quality evaluation was performed.

Calculate volume, PRs, frequency, plateau candidates, and comparison windows deterministically. Use AI only to explain those metrics in plain language and flag uncertainty. Add sample-size thresholds, evidence references in output, bounded input, output validation, a per-user cooldown/budget, timeout, and cache by workout/profile revision. Avoid recovery or injury recommendations until relevant user data and safety review exist.

## 13. UI/UX audit

The interface has clear login, day selection, exercise choice, set entry, PR, and progress paths. Calendar date cells use buttons; the logger supports normal and multi-stage sets and weight-unit conversion. Existing CSS is component-scoped by convention. The static hero asset is only about 13 kB. Dark presentation is built in, but no independent contrast audit was done. This review is based on source plus the previous local fixture inspection; a full current browser/mobile/screen-reader run was not performed because the real API/database was unavailable.

Highest-value UX refinements: preserve draft state visibly, show “Saving/Saved/Retry” for set and draft changes, retain selected date/month/tab on refresh, offer one-tap repeat last set, keep numeric keypad and large touch targets in the gym, trap focus in the logger modal, and use an accessible chart data table or textual summary. The workout page should distinguish no data from a network error. A profile editor would unlock already-supported goal fields. Avoid adding dense premium-style charts before logging becomes fast and reliable.

## 14. Performance audit

**Measured locally:** production build passes; largest JS output is React vendor 189,765 bytes raw / 59,665 gzip bytes. A synthetic `calculateMetrics` run over 1,040 workout days and 24,960 sets had 12.22 ms median and 25.84 ms p95 across 30 runs on this laptop. This is CPU-only, not page speed. The build reported 205 ms on a warm rerun; build time does not equal navigation time.

**Code-path findings:** returning-user startup serializes `/auth/me` and `/workouts/bootstrap` (`AuthContext.jsx:56-83`; `WorkoutDashboard.jsx:47-84`). Bootstrap returns every workout date and filters month in JS (`workouts.js:10-36`), so its payload grows with history. Edits/removes make a GET then a POST (`storage.js:117-145`). PRs expand all JSON sets; analytics loads all rows in its selected span. AI context loads all workouts, and provider latency is uncontrolled. History refreshes after set mutations. These are candidates for measured optimization; no query plan or live p95 was available.

If the API uses a **Render Free** instance, Render states it sleeps after 15 idle minutes and may take about a minute to restart ([Free services](https://render.com/docs/free), [FAQ](https://render.com/docs/faq)). The actual service plan was not verified. Measure 3–5 genuine cold loads and 20 warm loads on the public site, separating navigation, JS, auth, bootstrap, DB initialization, and query time. Set a usable-dashboard target from that baseline. An always-on tier is justified only if cold start dominates and the cost is acceptable. No Redis or background queue is needed for the current ordinary workout path.

## 15. Testing and QA

`npm.cmd test --prefix server` passed **13/13**. `node --test --experimental-test-coverage server/test/*.test.js` also passed 13/13 and reported **57.84% aggregate line coverage**, but only **16.63% for `server/routes/workouts.js`**. The tests cover AI parsing/context, profile validation, and draft validation. They do not form a committed DB/API/auth/browser suite. `npm.cmd run build` passed, executing `tsc` and Vite, but `tsconfig.json` allows JS without `checkJs`, so it is not a comprehensive JavaScript type check. No lint/test script exists at the root and no ESLint/Prettier config or CI workflow was found.

Prioritized tests:

1. Transactional two-device add, stale edit/delete 409, and lost-response retry with the same operation ID.
2. Legacy whole-day route cannot overwrite a newer set.
3. Draft type → close within 500 ms → reopen, slow draft GET during typing, failed save, and cross-device conflict.
4. Two accounts cannot read/update/delete each other's dates, drafts, profile, PRs, or analytics.
5. Valid/invalid dates, duplicate exercises, zero/negative/fractional reps, drop-stage totals, and full payload bounds.
6. Auth signup/login/logout/expired token/temporary DB failure; AI timeout, malformed output, and per-user budget.
7. Browser smoke: login, log/edit/remove a set, calendar keyboard use, mobile viewport, and post-release public-domain check.

Use Node test plus a disposable PostgreSQL database for server integration; add a small Playwright suite for actual UI behavior. Tools are choices, not a call to install a large testing stack without purpose. Add a CI gate for build, focused tests, dependency check, and post-deploy smoke.

## 16. DevOps and production readiness

`render.yaml` starts the server and uses `/api/health`. `vercel.json` rewrites SPA routes and caches hashed assets. `DEPLOYMENT.md` lists environment variables and timing diagnostics, but has a stale root-path example and implies cookie-only auth although localStorage bearer is also used. No Docker files, CI workflow, README setup, env example, migration tool, backup/restore rehearsal, or incident runbook were found. These are gaps, not reasons to add Docker immediately.

The health route always returns `ok` without checking PostgreSQL (`server/index.js:46-48`). Startup runs DDL before listening (`index.js:83-98`; `db.js:44-103`). Separate liveness from readiness, move DDL to versioned migrations, emit a build SHA from frontend and backend, and verify the actual public alias after promotion. Vercel provides [deployment checks](https://vercel.com/docs/deployment-checks); the project does not currently use them. Previous work observed a newer API marker and older public frontend alias, but this audit could not reverify the alias, so deployment mismatch is **unconfirmed today**.

Affordable deployment: keep Vercel static frontend, one Express service, and managed PostgreSQL. Prefer a stable API service if measured cold starts breach the user target. Use managed TLS/secrets, automated DB backups with a restore exercise, and application error reporting. Scale one layer at a time using observed latency, pool wait, and database plans.

## 17. Confirmed defects, security weaknesses, and main findings

“Confirmed” here means an executable code path or deterministic calculation is present at this commit; only the test and synthetic results above were run in this audit. Live frequency, severity, and exploitability may differ. D01–D05 are the **five functional defects/contract failures**; V01–V02 are security weaknesses counted separately. Other rows are risks or missing controls.

| ID | Issue | Category | Severity | File location | Recommended fix | Effort | Impact |
|---|---|---|---|---|---|---:|---|
| D01 | Legacy whole-day POST can overwrite a concurrent set mutation without revision/lock | Data integrity | High | `server/routes/workouts.js:365-466` | Retire or require expected revision under same lock | 8–14 h | Prevent lost workouts |
| D02 | Draft debounce is cancelled on fast logger close; slow GET can overwrite typing | Data integrity/UX | High | `WorkoutLogger.jsx:67-132` | Explicit hydration, flush/acknowledge, version drafts | 10–18 h | Preserve unfinished input |
| D03 | Bootstrap checks date pattern but not real calendar date; invalid date reaches DB error path | API | Medium | `workouts.js:10-36,40-51` | Reuse real date validator before query | 2–4 h | Predictable 400 instead of 500 |
| D04 | Full-day validation permits duplicate exercise names while edits select first match | Data contract | Medium | `workouts.js:54-93,304-307,365-466` | Reject duplicates; later use stable exercise IDs | 4–8 h | Unambiguous edits and analytics |
| D05 | All-time frequency is zero for one workout day | Fitness metric | Low | `analytics.js:186-204` | Define one-day denominator and test it | 2–3 h | Honest first-session view |
| V01 | DB certificate validation disabled in production | Security | High | `server/db.js:17` | Trusted CA/hostname verification | 3–6 h | Authenticated DB TLS |
| V02 | Logout cannot invalidate previously issued 30-day bearer token | Security | Medium | `auth.js:10-29,116-120` | Shorter sessions/refresh rotation or server sessions | 16–28 h | Better account recovery |
| R01 | No live cold/warm loading trace; serial auth + bootstrap | Performance risk | High | `AuthContext.jsx:56-83`; `WorkoutDashboard.jsx:47-84` | Time public path, then optimize cause | 5–8 h | Faster usable dashboard |
| R02 | Bootstrap returns all history dates | Scale risk | Medium | `workouts.js:10-36` | Month-window query plus summaries | 8–14 h | Bounded payload |
| R03 | Client creates new operation ID per request and has no same-ID retry | Reliability risk | Medium | `storage.js:147-153` | Persist ID for retry and reconcile | 16–28 h with stable IDs | Exactly-once visible save |
| R04 | Workout route has 16.63% line coverage | QA gap | High | `server/test/*` | DB/API and browser regression suites | 12–20 h | Safe changes |
| R05 | Mutation results stored indefinitely | Database risk | Medium | `db.js:90-96` | Timestamp, compact result, retention | 4–8 h | Bounded table growth |
| R06 | Startup DDL and process-only health | Operations gap | Medium | `db.js:44-103`; `index.js:46-48` | Migrations, readiness | 12–20 h | More reliable deploys |
| R07 | AI request has no timeout, output cap, or user budget | Cost/latency risk | Medium | `workoutAnalysis.js:111-166` | Abort, cap, quota/cache | 10–18 h | Predictable AI feature |
| R08 | Partial period/timezone comparison can mislead | Metric risk | Medium | `analytics.js:8-40,186-211` | User timezone and equal elapsed windows | 8–14 h | Trustworthy progress |
| R09 | Workout/draft sizes insufficiently bounded | Resource risk | Medium | `workouts.js:54-125` | Canonical schema and count/length limits | 8–14 h | Stable DB/analysis cost |
| R10 | Public release parity not automated | Release risk | High | `index.js:46-48`; deployment config | Build SHA + public smoke | 4–8 h | Know what users receive |

Old audit items B01–B05 and B08–B12 were repaired in commits `1b5538c` and `c05e199`; the earlier report's 12-defect tally must not be carried forward. A browser click and a disposable-DB concurrency check were run during those releases, but they are not a committed regression suite.

## 18. Missing features and worthwhile additions

Effort is one developer's rough hours including focused verification. Each row states data, backend, and frontend scope. Existing calendar, PR, streak, muscle distribution, and estimated 1RM are **not** listed as missing.

| Tier / ID | Purpose and user benefit | Data / backend / frontend approach | Difficulty / effort |
|---|---|---|---|
| Must F1 — export/restore | Gives ownership and backup of training history | Versioned owner-scoped JSON/CSV; validate import and preview duplicates; download/import UI | Medium, 12–20 h |
| Should F2 — templates/duplicate day | Reuse routine without repeated exercise selection | Template table with ordered exercises; list/apply endpoints; edit-before-save UI | Medium, 16–26 h |
| Should F3 — repeat last set and rest timer | Faster in-gym logging and pacing | No server table for first timer; local end timestamp; repeat prior validated set | Easy, 6–12 h |
| Should F4 — profile editor | Unlock existing goal/experience fields for useful context | Existing profile table/API; frontend form and validation | Easy, 5–9 h |
| Should F5 — weekly report | Explain progress with transparent data | User timezone/goal optional; deterministic matched weeks; summary UI | Medium, 12–20 h |
| Nice F6 — RPE/RIR and notes | Add effort/context missing from weight and reps | Optional per-set fields and validation; compact edit UI; avoid mixing unknowns into old trends | Medium, 10–18 h |
| Future F7 — offline/PWA sync | Allow logging with weak gym connection | Operation queue, stable IDs/revisions, conflict rules, local encrypted/clearable storage, PWA shell | Hard, 35–60 h |
| Future F8 — substitutions/plans | Help adapt a routine | Canonical exercise IDs/equipment metadata; deterministic eligible choices; review UI, optional AI wording | Hard, 25–45 h |

Defer sharing, videos, notifications, and recovery/deload recommendations until demand, privacy, and relevant input data justify them. AI is not necessary to calculate deterministic progress.

## 19. Code-quality improvements and examples

The root scripts have build but no lint. `tsconfig.json` enables `allowJs` yet not `checkJs`, so it will not reliably catch undefined JS identifiers. `WorkoutLogger.jsx` should be decomposed after behavior tests, not rewritten in one step. `storage.js` has unused exported `saveWorkoutForDate` and `getWorkoutDates` wrappers in the current client search; verify external callers before removal. Share numeric/date/weight conversion helpers across logger, analytics, and coach. Use typed validation errors instead of message-substring checks in `profile.js`.

**Example conditional mutation contract** (proposed, not implemented):

```json
{
  "operationId": "stable-uuid-kept-for-retry",
  "action": "update",
  "exerciseId": "stable-exercise-uuid",
  "setId": "stable-set-uuid",
  "expectedRevision": 17,
  "set": { "weightKg": 80, "reps": 8 }
}
```

Under one transaction, lock the owner's day, check/replay operation ID, reject a mismatched revision with 409, validate the new set, write revision 18, and return the new day/revision. A compact idempotency record can expire after a stated retry window. This avoids array-position ambiguity and redundant pre-edit GETs while preserving the current React UI.

## 20. Recommended architecture

Keep the modular monolith and the current deployment split. Move pure date, set, unit, PR, and metric rules into `server/domain` or `server/services` and call them from thin routes. Add a shared request/response contract where useful. Keep SQL in a small persistence layer for the workout mutation; there is no need for generic ORM adoption. Use one migration folder, one integration fixture database, and one deploy check.

Optional folder direction:

```text
src/features/workouts/{components,hooks,api}
src/features/analytics/{components,format}
src/context/AuthContext.jsx
server/domain/{workout,metrics,dates}.js
server/repositories/{workouts,drafts}.js
server/routes/{auth,workouts,analytics,profile,aiAnalysis}.js
server/migrations/
server/test/{unit,integration}/
e2e/
```

Use this structure only while touching the relevant files. Do not spend a release merely moving folders.

## 21. Project scorecard

Scores reflect source evidence, passing local checks, and missing assurance. For each dimension, 1–3 means little working coverage, 4–6 a working foundation with important gaps, 7–8 credible implementation with known limits, and 9–10 repeatable production evidence. Equal-weight evaluated dimensions total **71/130 = 54.6%, rounded to 55/100**. Performance is N/E because production loading/DB timings were unavailable; the local bundle and CPU measurements do not rate user experience. Scores are judgment, not a standardized benchmark.

| Dimension | /10 | Basis |
|---|---:|---|
| Architecture | 7 | Clear frontend/API/DB boundaries; some route/service coupling |
| Frontend | 7 | Lazy views and session retry; large logger and draft state gaps |
| Backend | 6 | Authenticated owner-scoped routes and atomic set path; legacy write route |
| Database | 6 | PK/FK/owner-date uniqueness; JSON constraints and migrations missing |
| Security | 5 | Parameterized owner-scoped queries; TLS trust/session revocation weaknesses |
| Performance | N/E | Build and CPU fixture measured; live p95/cold startup unknown |
| Scalability | 5 | Indexed day reads; unbounded date/PR/context scans |
| UI/UX | 6 | Clear core journey; draft feedback, modal/mobile assurance gaps |
| AI integration | 6 | Structured context and parser; no timeout/quota/quality evaluation |
| Code quality | 5 | Useful modules; large component, minimal static checking/lint |
| Testing | 3 | 13 passing tests; central write route 16.63% line coverage |
| Documentation | 4 | Deployment guide exists; no complete setup/restore guide |
| Production readiness | 4 | Deploy config/timing logs; readiness, migrations, CI, parity gaps |
| Portfolio value | 7 | Real full-stack domain trade-offs and deployed story if accurately explained |

## 22. Interview preparation — 25 project-specific questions with answers

1. **What is a workout in this model?** One owner/date row; multiple visits the same day merge.
2. **Why JSONB for exercises?** Fast nested day read and easy form serialization; fine-grained edits and historical rankings are harder.
3. **How do you prevent cross-user reads?** JWT middleware supplies `req.userId` and SQL predicates include it; add two-account regression tests.
4. **Why does the UI store a token and cookie?** It currently supports both transports; simplifying session design is an audit recommendation.
5. **What does logout revoke?** The cookie/local client token, not already copied signed JWTs.
6. **How does startup load a returning user?** `/auth/me` validates identity, then dashboard bootstrap retrieves day and dates.
7. **What is the likely long-load hypothesis?** Serial API calls plus possible hosting cold start; production timing is required.
8. **What did code splitting accomplish?** Logger, PR, analytics, and telemetry code are deferred until needed.
9. **Why did the former Edit bug pass build?** `allowJs` without `checkJs` did not comprehensively type-check JS callbacks; the bug was subsequently fixed.
10. **How does atomic set addition work?** Transaction, owner/date advisory lock, idempotency lookup, read/modify/write, commit.
11. **What remains unsafe about writes?** The legacy whole-day POST does not use that lock or revision.
12. **What is idempotency for?** A retry with the same operation ID returns the prior result without repeating a set add.
13. **Why is current client retry incomplete?** It creates a fresh ID per request and has no same-ID retry path.
14. **Why use stable set IDs?** Array indices can point to a different set after a concurrent deletion/reorder.
15. **What happens on a stale edit?** The set path compares expected JSON and returns 409; the old day path does not.
16. **What is a draft failure case?** Close within 500 ms cancels the pending save timer.
17. **How is drop volume computed?** Sum stage weight × stage reps; count the parent as one set.
18. **How are PRs chosen?** Greatest actual stage weight, then reps; they are distinct from estimated 1RM.
19. **What metric edge case remains?** One-day all-time frequency displays zero because denominator is zero.
20. **What DB index supports day lookup?** Unique `(user_id,date)` creates an index; additional duplicate indexes need measurement.
21. **When would you normalize sets?** After realistic PR/analytics query plans breach latency or write contention targets.
22. **What enters AI prompts?** Selected workout metrics/history and permitted profile fields, not account email/name.
23. **How can AI advice be grounded?** Deterministic metrics with sample counts and evidence references, then bounded explanatory text.
24. **Why use migrations?** Reviewable, repeatable schema rollout; startup DDL hides change sequencing and adds boot work.
25. **What makes a release verifiable?** Public frontend/API build IDs, smoke checks, DB readiness, and rollback/restore steps.

## 23. Resume wording

Use only bullets matching work personally performed; do not invent user numbers, latency gains, or a production test that did not happen.

- Built a React and Express workout tracker backed by PostgreSQL with calendar history, normal sets, and multi-stage drop sets.
- Implemented transactional, idempotent set mutations with owner/date locking and stale-edit conflict responses.
- Derived exercise records and stage-level volume analytics from authenticated workout history.
- Integrated optional AI summaries using computed workout metrics and selected training preferences.
- Reduced initial JavaScript work with lazy feature modules and a combined workout bootstrap endpoint.

## 24. Prioritized implementation roadmap

P0 protects user data/release identity; P1 makes daily use and operations dependable; P2 follows measured need; P3 is optional. Hours are rough one-developer estimates including focused verification. Core tasks below sum to **134–234 h**; feature work in section 18 is additional and selectable. Dependencies matter more than phase labels.

| Task | Phase | Priority | Affected files | Change and dependency | Difficulty / hours | Expected impact and acceptance |
|---|---|---|---|---|---|---|
| O1 | 6 Production | P0 | `index.js`, build/deploy config | Build IDs, public alias/API parity; no dependency | Easy 4–8 | Public URLs show target commit and smoke passes |
| O2 | 3 Performance | P0 | frontend timings, `performance.js` | Cold/warm trace; after O1 | Easy 5–8 | Record auth/bootstrap/usable p50-p95; identify cause |
| W1 | 1 Critical | P0 | `workouts.js`, `storage.js` | Retire/protect whole-day POST; T1 | Medium 8–14 | Concurrent writes cannot silently overwrite |
| W2 | 1 Critical | P0 | `WorkoutLogger.jsx`, drafts route | Hydration/save/version; T1 | Medium 10–18 | Rapid close and slow GET preserve latest input |
| T1 | 6 Production | P0 | `server/test`, browser suite | Disposable DB and core smoke; no dependency | Medium 12–20 | Conflict/idempotency/auth tests gate changes |
| W3 | 1 Critical | P1 | workout schema/route/client | Stable IDs, revision, same-ID retry; W1,T1 | Hard 16–28 | One-request edit, exact replay, 409 conflict |
| S1 | 1 Critical | P1 | `db.js`, hosting cert | Verify DB CA; staging connection | Easy 3–6 | Certificate validation on in production |
| S2 | 1 Critical | P1 | `auth.js`, `AuthContext.jsx` | Session revocation/transport decision; T1 | Hard 16–28 | Old token unusable after account-wide signout |
| P1 | 2 Refactor | P1 | `workouts.js`, client forms | Canonical validation, real dates, bounds; T1 | Medium 8–14 | Bad/oversized input gets 400, no writes |
| P2 | 3 Performance | P1 | bootstrap, dashboard | Window date history; O2 | Medium 8–14 | Payload stays bounded with old history |
| M1 | 2 Refactor | P1 | `analytics.js`, `streak.js` | One-day frequency, timezone/matched periods; T1 | Medium 8–14 | Fixture metrics consistent at boundaries |
| D1 | 6 Production | P1 | `db.js`, `index.js`, migrations | Versioned migration/readiness; backup first | Medium 12–20 | Restart runs no DDL; DB outage fails readiness |
| A1 | 5 Advanced | P2 | AI route/service | Timeout, cap, quota, grounded output; T1 | Medium 10–18 | Bounded cost/latency and validation |
| U1 | 4 UI/UX | P2 | calendar/logger/analytics | Saved status, modal focus, error states; W2 | Medium 8–14 | Keyboard/mobile smoke and honest feedback |
| D2 | 6 Production | P1 | `DEPLOYMENT.md`, root docs | Setup, backup/restore, rollback, CI; O1,D1 | Easy 6–10 | New maintainer can deploy/recover from docs |

### Phase order and checklist

- [ ] **Phase 1 critical:** W1, W2, W3, S1, S2; test before rollout.
- [ ] **Phase 2 refactor:** P1 and M1; extract shared metric/validation helpers while touching these paths.
- [ ] **Phase 3 performance:** O2 and P2; use live timings before changing hosting or DB layout.
- [ ] **Phase 4 UI/UX:** U1, profile editor, fast repeat, accessible chart summaries.
- [ ] **Phase 5 advanced:** A1; then select F1–F8 by real user need.
- [ ] **Phase 6 production:** O1, T1, D1, D2; automate release and recovery gates.
- [ ] Recheck every closed item against its acceptance condition and update this report's snapshot/date.

## 25. Final recommendations

First establish what code users receive and where they wait. Then close the old write bypass and draft-loss path, backed by a small disposable-PostgreSQL and browser suite. Move schema and health to an explicit release process. Spend product time on export, templates, and quick logging after the core data path is trustworthy. Keep the architecture small; choose caching, a paid API tier, normalized tables, or offline sync only from measured need and a clear user benefit.

## 26. Commands, results, and audit limits

| Check | Result |
|---|---|
| `git rev-parse --short HEAD`; `git status --short` | `c05e199`; prior untracked short priority report was present before this rewrite |
| `rg --files` and targeted `rg -n`/`Get-Content` | Reviewed frontend, routes, services, SQL, config, docs, and test inventory |
| `npm.cmd run build` | Passed; warm rerun Vite build reported 205 ms |
| `npm.cmd test --prefix server` | 13 passed, 0 failed |
| `node --test --experimental-test-coverage server/test/*.test.js` | 13 passed; 57.84% aggregate line, 16.63% workout route line |
| `npm.cmd audit --offline --json`, root and server | 0 cached advisories; online current advisory status not established |
| Synthetic `calculateMetrics` Node fixture | 1,040 days / 24,960 sets; 30 runs; median 12.22 ms, p95 25.84 ms |
| Production build asset inspection | Largest JS file 189,765 bytes raw, 59,665 gzip |

No `DATABASE_URL` was available in the audit environment, so no live PostgreSQL schema inspection, `EXPLAIN ANALYZE`, migration, or authenticated API test was performed. Initial audit web fetch could not reach the public URLs. The follow-up below provides two public HTTP timing observations, but no full real-user loading trace, mobile browser test, or AI-provider quality claim. The prior local browser and disposable-DB checks from earlier releases are history, not rerun evidence. The UI review is primarily source-based. Security review is defensive source inspection, not a penetration test. Effort estimates are planning ranges, not guarantees.

### Implementation follow-up, 4 December 2026

This report scores the audited `c05e199` baseline. Work completed afterward in the same workspace includes rejecting the old whole-day write route with 410 (D01), saving drafts before closing the logger and waiting for hydration (D02), validating real bootstrap dates (D03), correcting one-day all-time frequency (D05), preserving operation IDs for a network retry, bounding AI provider requests, redacting request paths, adding release markers/readiness, and adding CI plus route tests. The local build and **19 server tests** pass after the subsequent input-validation and session-recovery changes. D04's historical duplicate data remains unexamined. The score and roadmap are baseline judgments, not a claim that every item is complete.

With network access for the release check, the public API's first health request took about **17.07 seconds to first byte** and the immediately repeated request about **0.36 seconds**; the public frontend still served `index-CjlMPP-a.js` from an earlier build. These are two point observations, not a p95 benchmark. Commit `e064422` was promoted to the public Vercel domain and manually deployed on Render. The public frontend build marker and API health marker both showed that commit; `/api/ready` returned `{"status":"ready"}`. A signed-in dashboard and logger opened without browser console errors. The validation and session-recovery release `0a92d22` was subsequently deployed to both public services; its frontend and API release markers matched and readiness passed.

A following client optimization removes the extra day GET before set edits and removals. It sends the displayed set as `expectedSet`, retaining the server's conflict check. After a successful set mutation, the dashboard uses the returned day and updates its local date list instead of immediately refetching bootstrap. Records and analytics still refresh when opened. The production deployment of this optimization must be verified separately; local build and all 19 server tests pass.
