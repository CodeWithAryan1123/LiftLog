# LiftLog engineering audit

3 December 2026 · Working tree at `091f137` · Decision document for the maintainer

## 1. Executive summary

**Suitable for a supervised demo. Hold broader rollout.** A lifter can record sets and see history, yet an ordinary Edit click fails in the local draft branch of the code, two devices can overwrite one another, and identical training sessions can produce conflicting progress reports. Fix the write path and metric definitions before expanding coaching.

This report counts **12 distinct functional defects** (B01–B12). One was reproduced in the browser, one by executing both metric implementations, and ten follow directly from specific code paths. Risks, product choices and missing capabilities are tracked separately. Security severity counts are unevaluated. See §§10 and 26 for boundaries. The scorecard and effort totals appear in §§21 and 24.

## 2. Current project overview

One React single-page app talks to one Express API and one PostgreSQL database. The primary record is a **training day**. Starting, pausing and finishing separate sessions have no persisted meaning. A day with data counts immediately. Records, streaks and insights are calculated views.

The working tree includes unpublished draft and editing work in `server/db.js`, `server/routes/workouts.js`, `src/components/WorkoutLogger.{jsx,css}`, `src/utils/storage.js` and `server/test/workoutDraft.test.js`. Findings tagged **local** depend on those edits. Line numbers refer to this snapshot. Deployment parity remains unresolved from the prior release check.

## 3. Repository structure and evidence key

| Area | Responsibility |
|---|---|
| Root | Two npm manifests and locks across root/server, Vite and TS configuration, HTML, Vercel routing, Render blueprint and DEPLOYMENT.md |
| src/main.jsx → App.jsx → WorkoutDashboard.jsx (D) | React root, optional idle telemetry, auth gate and tab/date state |
| src/components/*.jsx and adjacent CSS | LoginPage, Calendar, StreakCard, BodyPartSelector, ExerciseList, WorkoutLogger (L), PRTracker, AnalyticsDashboard (A), WorkoutAnalysis (C) |
| src/context/AuthContext.jsx, src/utils | Session lifecycle, API origin, storage.js (S) HTTP functions and streak.js calendar rules |
| src/data/exercises.js, src/assets, public | Static exercise names and artwork. No image-heavy workout path |
| server/index.js, middleware, db.js | Composition, request logging/timing, authentication, pool and startup DDL |
| server/routes/*.js | auth, workouts (W), analytics (M), profile, ai-context (file aiContext), ai-analysis (file aiAnalysis) |
| server/services/*.js | workoutContext (K), workoutAnalysis (G), workoutProfile validation and serialization |
| server/test | Node tests for context, provider and local draft validation |

Letters in evidence references resolve to these exact files. For example L:568 is `src/components/WorkoutLogger.jsx` line 568. Other component names resolve under src/components, route names under server/routes.

## 4. Architecture diagrams

### System

```mermaid
flowchart LR
  Browser --> Vercel[Static Vite build]
  Browser --> API[Express on Render]
  API --> PG[(PostgreSQL)]
  API --> Provider[Optional chat completions provider]
  Browser --> Telemetry[Vercel analytics and speed insights]
```

### Authentication

```mermaid
sequenceDiagram
  participant UI
  participant Auth as Express auth
  participant DB
  UI->>Auth: Sign up or log in
  Auth->>DB: Create or look up user
  Auth-->>UI: User, signed token and cookie
  UI->>Auth: Restore via GET /me
  Auth->>DB: Read verified user's profile identity
  alt Valid
    Auth-->>UI: Display dashboard
  else Invalid or deleted
    Auth-->>UI: Return to login
  else Temporary failure
    UI->>UI: Preserve session and offer retry
  end
```

### Creating a workout

```mermaid
sequenceDiagram
  participant L as Logger
  participant S as storage.js
  participant W as Workouts API
  participant DB
  L->>S: Add set for exercise and local date
  S->>W: GET day
  W->>DB: Read exercises
  W-->>S: Array
  S->>S: Append in memory
  S->>W: POST replacement array
  W->>DB: Upsert day or delete empty day
  W-->>L: Updated array via storage
  L->>L: Notify dashboard and refresh records
```

### Frontend communication

```mermaid
flowchart TD
  App --> AuthContext
  App --> Dashboard
  Dashboard --> Calendar
  Dashboard --> Logger
  Dashboard --> Records
  Dashboard --> Analytics
  Analytics --> Coach
  Logger & Records & Analytics & Coach & Dashboard --> Storage
  Storage --> Express
  AuthContext --> Express
  Express --> Routers --> Pool
```

### Current entities

```mermaid
erDiagram
  USERS ||--o{ WORKOUTS : logs
  USERS ||--o| WORKOUT_PROFILES : configures
  USERS ||--o{ WORKOUT_DRAFTS : resumes
  USERS {
    uuid id PK
    varchar email UK
    varchar name
    varchar password
  }
  WORKOUTS {
    uuid id PK
    uuid user_id FK
    date date
    jsonb exercises
  }
  WORKOUT_PROFILES {
    uuid user_id PK,FK
    varchar primary_goal
    int training_days_per_week
  }
  WORKOUT_DRAFTS {
    uuid user_id PK,FK
    date date PK
    varchar exercise_name PK
    jsonb draft
  }
```

### Insights

```mermaid
flowchart LR
  Idle[Open Analytics] --> Read[GET ai-context]
  Click[Generate] --> Generate[POST ai-analysis]
  Read & Generate --> Context[History and optional profile]
  Context --> Metrics[Normalize and aggregate]
  Metrics --> Charts
  Metrics --> Gate{Generation requested and history present}
  Gate -->|Yes| Prompt[Selected JSON fields]
  Prompt --> Model --> Parser --> Coach
  Gate -->|No history on generation| Error[422]
```

## 5. Technology stack

React 19 hooks and native fetch suit the small view graph. Vite 8 splits the runtime and feature modules. Plain CSS tokens reduce component dependencies. Node ESM, Express 4, pg 8 and parameterized SQL make query behavior visible. bcryptjs, jsonwebtoken, cors and express-rate-limit cover specific middleware needs. AI uses fetch directly. Native fetch and node:test require a compatible Node runtime. Pin the tested runtime across build and host. Versions here describe repository manifests, not current registry releases.

This is a conventional small modular monolith. Direct SQL in routes is manageable for simple reads. Cross-layer imports and repeated calculations weaken that separation as workflows grow. Keep one deployable API.

## 6. Existing feature inventory

| Capability | Evidence and status |
|---|---|
| Registration, sign-in, restore, logout | LoginPage:5–112, AuthContext, auth:40–132. Implemented. Fixture login exercised |
| Calendar, historic logging, streak | D:30–98, Calendar:10–78, streak.js. Local dates, Sundays skipped, prior training day grace. No configurable schedule |
| Exercise selection | Seven hardcoded muscle groups, static list and logged counts in BodyPartSelector and ExerciseList:4–55 |
| Add/remove sets, stages and weights | L:184–438, S:103–132, W:289–390. Normal and staged paths exist. Editing fails locally |
| Unfinished inputs | Local L:67–130 and W:125–169. Debounced server drafts, incomplete restoration |
| Personal records | W:211–271 and PRTracker:5–54. Derived highest stage weight with reps tie-break |
| History and progress | Calendar drill-down, weekly/monthly/all summaries, daily bars, muscle rankings and eight exercises by volume, M:142–227 |
| Coach | C:68–223, K:160–216, G:80–133. Deterministic charts and optional generated text. Live quality unknown |
| Training preferences | Profile GET/PUT exists. No profile form or matching API wrapper in S |

## 7. Frontend audit

- **Navigation and state.** App selects login, retry or a lazy dashboard. D uses local tabs without URL history, so refresh loses the selected day/tab. Optional query parameters would support shared navigation within an account. Context for identity and local state for forms suffice. No global store needed.
- **Loading.** D fetches in parallel with session restoration and gates display on user. A cancelled effect ignores stale responses, but network work continues. Date changes keep previous counts until replacement and failures can display “No exercises logged” beside an error. Bind data to date, separate unavailable from empty, and provide retry. Lazy logger has a null fallback. Show immediate opening feedback.
- **State ownership.** L spans more than 800 lines across requests, conversions, edits and rendering. Extract a controlled stage editor, set row and draft hook. Keep pending, dirty and acknowledged versions explicit. Guard late saves against a changed date. L:47–65 refetches every PR whenever the day array changes. D:88–94 starts toast timers without cancelling earlier timers. Rapid PRs can shorten feedback. Clear on replacement/unmount. No measured memory leak.
- **Data lifetime.** S:17–65 shares identical outstanding authenticated GETs. D caches date history until the next eligible load after 60 seconds or a save. This is demand-driven. StreakCard memoizes by dates and can miss midnight in a long-open tab. Refresh local day on focus/rollover. Calendar initializes to today when remounted even if another month is selected. Derive initial view from selectedDate.
- **Validation and errors.** Login has labels, required fields and a submitting guard. Standardize numeric form errors, stage completeness, pending saves and recovery after a failed write. React error boundaries around lazy panels would offer recovery from chunk failures after releases. Auth startup already handles temporary failures and a 30-second timeout.
- **Reuse.** Share number/date presentation across A, C and PRTracker. Generate body-part buttons from a single catalog. Remove unused getWorkoutDates client wrapper after checking callers, preserving the public route. Avoid blanket memoization. Profile first.

## 8. Backend audit and API inventory

All paths below include /api. Y means Express auth middleware. Dated paths use YYYY-MM-DD, month uses YYYY-MM. User means id/name/email. Day means an exercise array with bodyPart, exercise and sets. Most successes are 200. Errors usually carry error, sometimes code. Mounts are in server/index.js:38–48.

| Method and path | Auth | Inputs | Purpose and response | Evidence, issue and next change |
|---|---|---|---|---|
| GET /api/health | No | none | Liveness, status ok | index:46. Add separate readiness |
| POST /api/auth/signup | No | name,email,password | Create, 201 user/token and cookie | auth:40. Map unique conflict consistently |
| POST /api/auth/login | No | email,password | Sign in, user/token and cookie | auth:82. Share input schema |
| POST /api/auth/logout | No | none | Clear cookie, success | auth:116. Document device scope |
| GET /api/auth/me | Y | none | Current user | auth:122. Use stable missing-account code |
| GET /api/workouts/bootstrap | Y | date,month | Day as workout, monthDates, allDates | W:10. Validate real calendar, bound history eventually |
| GET /api/workouts/dates | Y | optional month | Ordered date strings | W:174. Add explicit span |
| GET /api/workouts/prs | Y | none | Exercise map to weight,reps,bodyPart,date | W:211. Stable tie order and single-exercise option |
| GET /api/workouts/:date | Y | date | Day or [] | W:274. Include revision via header |
| POST /api/workouts/:date | Y | exercises array or exercise,bodyPart,sets | Replace day or change exercise, returns day. Empty day removes row | W:289. Separate explicit mutations and conflict checks |
| GET /api/workouts/drafts/:date/:exerciseName | Y | path | Local draft or null | W:125. Include unit/version |
| PUT same draft path | Y | draft object | Local upsert, returns draft | W:139. Order writes |
| DELETE same draft path | Y | path | Local clear, success | W:159. Match acknowledged revision |
| GET /api/analytics | Y | range week/month/all, default month | summary,progress,daily,muscleGroups,exercises | M:142. Correct windows and expose dates |
| GET /api/profile | Y | none | Sparse preferences or null | profile:20. Add UI |
| PUT /api/profile | Y | primaryGoal,experienceLevel,preferredWorkoutSplit,trainingDaysPerWeek,trainingGoals | Replace preferences, sparse result | profile:35. Explain omission clears values |
| GET /api/ai-context | Y | none | Versioned context with history, profile, metrics and progression | aiContext:9. Bound series |
| POST /api/ai-analysis | Y | none | analysis,context,history | aiAnalysis:13. Avoid full context echo and bound generation |

Express applies CORS, JSON parsing, request and timing middleware, then routers. Route-local try/catch duplicates status mapping. Generic middleware returns 500 even for parser errors. Profile matches message text to classify validation. Use typed domain errors, a common async adapter, request IDs and stable codes with appropriate 400/404/409/413/422 semantics. Keep existing fields during rollout. No URI versioning or cursor pagination. Introduce additive changes first, version only incompatible contracts. The existing single-exercise path also reads before replacing JSON. A transaction around the final write alone cannot protect a stale client snapshot.

## 9. PostgreSQL review

DDL lives in server/db.js:initDb. Users have UUID identity, unique normalized email in application writes and required identity fields. Workouts reference users with cascading deletion, a unique (user_id,date), required JSONB default [] and timestamps. Profiles share the owner key with optional preferences and a goals array. Local drafts use a composite key independent of workout existence. Account removal cascades across these children. Exercise names, sets and stage order live inside JSON. Historical PRs and generated reports have no independent table.

- JSONB makes one-day retrieval simple. Database constraints do not enforce shape, unique exercise identity, integral reps or stage consistency. Add schema validation before storage, a JSON array check, profile days 1–7 and explicit revision. Preserve legacy rows through read normalization, backfill only after counts and backups. Audit duplicate names before merging. No live duplicate or orphan counts were collected.
- PostgreSQL already indexes the unique pair. idx_workouts_user_date duplicates that shape. The owner-only index may overlap its prefix and the date-only index may help other jobs. Inspect actual plans, usage and constraint ownership before removing anything. No missing index is demonstrated for day lookups. A generic JSON index will not remove the stage expansion and ranking in W:211. If normalized, index exercise history by owner, exercise and descending day.
- Dates are calendar DATE values. TIMESTAMPTZ records events. Use one user calendar boundary for metrics and UTC for event instants. updated_at defaults only initialize values. Existing writes often set it explicitly. Check unused metadata consumers before pruning.
- Pool maximum 10 per process, 30 s idle, 10 s connect timeout (db.js:10–18). Set replicas × pool limit below the database allowance with admin headroom. Track queue wait separately from query time. No row-by-row SQL loop evident in core reads. K:197 runs two independent queries serially. Large scans and JSON transfer are the main scaling candidates.
- Thousands of registered users may fit one service and managed PostgreSQL with bounded reads, conflict-safe writes, indexed dates and measured concurrency. Capacity depends on simultaneous sessions and history sizes. Establish plans and latency under representative load before partitioning.

## 10. Authentication, privacy and defensive controls

**Control inventory only. Critical, High, Medium and Low vulnerability counts are all unevaluated.** This review does not establish exploitability, cross-account isolation under adversarial requests, dependency advisory status or OWASP compliance.

| Control | Observed implementation | Operational requirement |
|---|---|---|
| Identity | auth:7–38,40–112 uses bcrypt cost 10, six-character minimum, signed 30-day JWT, HTTP-only cookie with production Secure and SameSite=None. Client also stores a bearer value | Define one documented session lifecycle including expiration, device logout, recovery and revocation. Review password policy and managed identity options |
| Server ownership | middleware/auth.js verifies identity and assigns req.userId. W:8,20–25,125–165,211–254,274–386 bind owner in reads, writes and deletes. Profile, metrics and K:197 also use server identity | Maintain explicit owner scope in every repository method. Require independent assurance of tenant separation before general release |
| Browser boundary | index:19–33 uses configured credentialed origins. AuthContext and S use credentials. React renders text fields. No refresh route in inventory | Document origin, cookie, request integrity, output encoding and browser header policies with the hosting owner |
| Operations | Login/signup limiter configured for 100 per 15 minutes. G reads provider settings on server. Ignore rules exclude environment files. Logging and timing middleware have different formats | Define account recovery, rate budgets, retention, redacted route templates, managed secrets, TLS trust and dependency maintenance |
| Privacy | Profile and training history feed optional generation. No account deletion/export UI in inventory | Explain provider processing, offer export/deletion, define backup retention and obtain user choice |

The ordinary workout contract selects by date and exercise within the authenticated owner. The client supplies no target account ID in that contract. Backend enforcement is visible independently of the React gate. Whether someone can cross accounts by manipulating requests remains **unverified**. Independent assurance should cover access control, cryptography, injection, design, configuration, component provenance, authentication, integrity, monitoring and external requests, including XSS, CSRF, SQL handling and privacy. No secret contents are reproduced.

## 11. Fitness calculations and data integrity

**Worked drop example.** A 40 kg × 6 stage and a 30 kg × 4 stage count as one set, ten reps and 360 kg·reps. M:45–72 sums each stage correctly. The parent carries 40 and 10 for display. Multiplying parent values would incorrectly yield 400. W:211 ranks stages by weight then reps. Removing a winning set changes the next query's winner because records are computed live. Add a final deterministic date tie-break and define whether the first or most recent tied record wins.

**Progress experiment.** Two identical days each contained 60 × 5 followed by 30 × 5. Both total 450 per day. The Epley-style estimate is weight for one rep, otherwise weight × (1 + reps/30). The first set estimates 70 and the last 35. M:100–115 compares those endpoints, producing −50%. K:64–123 compares each day's best and returns 0%. Use per-session bests, require two comparable dates and label the actual window. A:136–144 currently labels within-window change as prior-period change. Avoid false precision for sparse data and high-rep estimates.

**Dates and frequency.** M:8–40 starts weeks Monday in server time. A user near midnight can see another date in D. Current partial periods are compared to full previous periods and elapsed milliseconds can cross daylight-saving changes. Use explicit inclusive local dates and equal elapsed windows, stating how shorter months are handled. K measures first-to-last span, ignoring inactivity after the last workout. Streak skips Sundays regardless of goal. Explain these different denominators.

**Entry rules.** Zero external weight is meaningful for bodyweight work but volume then reads zero. Show reps separately. Negative weights and nonpositive reps are rejected on normal validated writes. Integer reps, duplicate names, empty numeric strings and contradictory stage flags need a canonical schema. L filters incomplete stages and can silently omit partially entered work. Confirm intent before dropping data. Keep kg internally, convert only for display and preserve full precision through unrelated edits. An empty day array deletes the day. Define completion and planned dates before adding duration, rest or adherence claims.

**Potential failures, separate from the counted defects**

| Risk | Evidence and consequence | Mitigation |
|---|---|---|
| Lost writes and duplicate retries | S:103–132 reads, mutates by array position and replaces a day. Two devices can both read revision N and the last write wins. A retry after a lost response may append twice | Stable IDs, expected revision, atomic mutation, idempotency key and conflict UI |
| Stale draft write | L:67–130 loads asynchronously, debounces 500 ms, cancels timers on unmount and fires deletion independently of writes. A late read can replace typing or a late write can restore submitted input | Track dirty fields, serialize saves, flush before close, reconcile versions and acknowledge deletion |
| Stale notifications | L:47–65,184–257 treats unknown PR like no PR. D:88 receives callbacks after network waits | Return authoritative PR outcome with save, guard by date and avoid success claims while pending |
| Invalid timeline | W:10 checks shape while W:40 checks actual calendars. Impossible dates can reach SQL. Repeated exercise names confuse React keys and first-match editing | Central date validator, canonical exercise IDs, explicit 400 |
| Ambiguous failure | S:17 reads JSON before trying text from the same body. D can show empty and error together | Read body once and support a focused retry without losing input |

## 12. AI integration

G:4–45 defaults to an OpenAI-compatible chat completions endpoint and gpt-4o-mini, configurable on the server. G:80–133 uses temperature 0.2 and JSON object mode. K queries training days and an optional profile, normalizes valid stages, sorts, calculates muscle distribution and builds performances. G selects history, analytics, progression and permitted profile fields. Direct account name and email are outside that selection. Dates, exercise labels, preferences and detailed recent training still leave the service when generation is requested. Disclose that scope before generation.

**Personalization is real but limited.** Metrics reflect the individual history. The profile endpoint can carry goals, experience, split and planned days, but the normal UI cannot collect them. One valid day qualifies. Recovery, pain, fatigue, sleep and effort are unknown. Generated accuracy, real latency, provider retention and spend are unmeasured. The prompt discourages medical advice and invented facts. Text validation cannot establish truth or suitability.

| Decision | Recommended implementation |
|---|---|
| Calculate locally | Volume, dates, PRs, equal-window consistency, comparable-session trends, plateau flags with sample counts and weekly totals. Use deterministic fixtures |
| Let AI explain | Summarize validated changes in plain language, cite exercise/date evidence, state uncertainty and offer optional next steps. Suppress unsupported recovery or loading conclusions |
| Bound input | K:166 limits recent workouts to 12, while K:78–123 retains every performance. Send aggregates and a bounded comparison sample. Treat user labels as data. Omit redundant raw history and unnecessary free text |
| Validate output | G:32–74 asks for string fields and also an array. Specify one schema, required nonblank fields, lengths, 2–3 suggestions and evidence references. Reject unsupported figures and offer a deterministic summary |
| Control latency and cost | Add abort deadline, per-user generation allowance, output cap, usage counters and caching keyed by owner, history/profile revision, prompt and model. Deduplicate concurrent requests. Retry transient failures only within a small budget and respect provider backoff |
| Handle failure | aiAnalysis:13–48 maps insufficient history 422, missing configuration 503, provider throttling 429 and named upstream failures 502. Normalize parser/network failures, retain charts and show retry guidance |

There is no persisted insight table or observed live quality benchmark. Start with a short, human-reviewed fixture set covering sparse, flat, improving and mixed histories. Require every numeric statement to match a supplied metric.

## 13. UI and UX

**Rendered local inspection.** Used the existing built UI with a loopback fixture service. The login form exposed named email/password controls. Login opened the dashboard, seven muscle buttons, a calendar and one sample exercise. The day summary read “1 exercises” and “1 sets”. Calendar days appeared as generic elements. The logger exposed an unnamed close control, weight/reps inputs and Edit. Edit produced a ReferenceError. This was a DOM/accessibility inspection. Visual design, registration, Records, Analytics and narrow-screen behavior below are source-based.

- Login doubles as landing. Keep the short form. Add recovery and a one-sentence first-workout guide after signup. Explain the first choice with a direct action to select a muscle group.
- D and App.css:350 onward stack the layout and allow horizontal navigation. On phones, prioritize today's next exercise, offer a collapsible calendar, and keep the save action visible above the keyboard. Test 320, 390 and 768 px, landscape, zoom and long exercise names. Check for clipped actions in L CSS overflow regions.
- The dark palette, cyan emphasis, Inter fallback and shared radii/spacing in src/index.css form a coherent base. Strengthen muted labels, check contrast and visible focus, respect reduced motion and avoid conveying selection solely through color. A second theme has lower value than readable controls.
- Replace date divs with buttons named by full date and workout status. Announce selected day, tab and range. Give L a named dialog, focus containment, Escape, focus return and explicit input labels. Show saved/pending/failed states and undo for removal.
- PRTracker groups records and elevates three heaviest absolute loads. Different lifts have different scales. Emphasize recent improvements and link to the relevant day. On history, retain month and date across tabs.
- A shows useful empty states and range controls. Rename “Training frequency” over the volume chart, show years across years, remove artificial bars for zero, label all-time coach scope, and offer chart data as text. C:126 selects the longest series. Let the lifter select another exercise.

## 14. Performance

| Path | Evidence | Recommended measurement and change |
|---|---|---|
| First paint | In-memory Vite build produced 45 modules. Entry JS ~8.2k characters, shared React ~190k, dashboard ~15.5k, logger ~12.8k, analytics ~17k. Optional font loads asynchronously. Telemetry waits for idle in main.jsx | Measure compressed transfers and mobile LCP/INP on actual domain. Keep feature splitting. Inspect font cost before self-hosting. Starter artwork has no observed critical import |
| Return visit | App and D overlap identity and bootstrap once dashboard loads. W:20 uses one statement with a day lookup and ordered dates. It sends all dates and a redundant month subset for compatibility | Measure cold and warm auth/bootstrap separately with browser timing and server_ready/database_init/db_query. Verify public asset identity first |
| Save | S:103 and D:88 trigger read, replacement, bootstrap refresh and potentially repeated PR reads. Draft calls add traffic | Return changed day, record result and calendar delta. Invalidate affected queries and count requests per normal/drop save |
| Charts | A:95–110 computes a full maximum for every day, quadratic work. M:85–118 repeatedly expands stages. C loads full context even before generation | Compute maximum once, normalize stages once, aggregate long periods by week and request detailed histories on demand |
| Data growth | W:211 expands all stages. K:197 loads history and profile sequentially. Generation recomputes and echoes context. Maps, JSON and chart nodes grow with history | Compare query plans, response bytes, heap and p50/p95 on synthetic 30/365/2,000-day histories. Consider incremental daily summaries after profiling |
| Pool and startup | index.js waits for DDL. db.js logs slow query elapsed time including pool delay | Move DDL to release migrations. Compare idle startup, pool wait and query execution before changing hosting |

No reliable live response-time, CPU, memory or throughput benchmark is available. **Defer Redis and job queues.** Start with bounded queries, response reuse and one API process. Consider shared caching only if repeated expensive reads persist across replicas. Queue generation only if measured duration, retry or durability requirements justify asynchronous status and worker operations.

## 15. Testing and QA

All **13** working-tree Node tests passed. Five provider/input tests, six context/profile tests and two local draft validator tests cover selected transformations and mocked provider/database behavior. The committed release alone had 11 in the preceding run. No measured coverage percentage. No committed browser, component, real DB integration or multi-device suite found. Build success missed B01.

| Priority | Regression fixture | Required result |
|---|---|---|
| P0 | Edit normal and staged historical sets, cancel and reopen | Persist only confirmed values and update records |
| P0 | Two clients change the same day, then replay an acknowledged operation | Preserve both changes or show a recoverable conflict, one effect per operation |
| P0 | Enter pounds, clear, close quickly, reopen and simulate late draft response | No unit drift, lost typing or resurrected draft |
| P0 | Toggle stages, remove final set, fractional reps, duplicate exercises | Canonical stages, valid integer reps and correct calendar removal |
| P1 | Identical sessions, equal-weight PR, removed PR, zero load | Agreement across day, records, charts and context |
| P1 | Midnight, Sunday, leap day, short prior month, future date and empty history | Explicit boundaries and unavailable comparisons |
| P1 | Signup, login, retry after timeout, expiry, logout and account switching | Predictable state transitions and scoped data lifecycle |
| P1 | Provider unavailable, invalid JSON, blank fields, throttle and no history | Stable codes and usable local charts |
| P2 | Keyboard-only logger, mobile viewport, back navigation and lazy chunk failure | Reachable controls, recoverable errors and retained selection |

Keep node:test for pure logic. Add Supertest with disposable PostgreSQL for route contracts after approval. Use Vitest and React Testing Library for controlled forms and timers, Playwright for a short real-browser journey. Track critical workflow pass rates before setting a coverage target. Obtain separate independent security assurance.

## 16. Operations and readiness

- **Environment.** Vite uses VITE_API_URL or localhost:5000 in development and relative URLs in production. Vite also defines a proxy. Ensure deployed origin configuration agrees with Express FRONTEND_URLS. Document supported Node version, database configuration, signing configuration and optional provider settings using placeholder values. Keep server-only configuration out of browser builds.
- **Delivery.** vercel.json rewrites SPA paths and caches hashed assets immutably. render.yaml starts server from server/, auto-deploys and checks /api/health. Root postinstall installs server dependencies too. Both lockfiles exist. Prefer reproducible clean installs per service. No tracked CI workflow, container configuration, README, environment template or migration chain found. Docker is optional for reproducible local PostgreSQL.
- **Release evidence.** On 2 December GitHub reported successful Vercel production deployment for 091f137. The public homepage then served the older login/dashboard bundle. API health returned 200. That check proves process availability only. Verify domain mapping, build root, commit and public asset fingerprints in both hosts. No fresh production changes or parity claim in this audit.
- **Reliability.** server/index.js:51 onward handles termination but closes the pool before stopping HTTP intake. Mark unready, stop accepting traffic, drain with deadline, then close the pool. Keep cheap liveness and separate bounded DB readiness. Check managed HTTPS termination, proxy configuration and hostname redirects in hosting settings.
- **Observability.** Compare DEPLOYMENT.md with middleware/logging.js and performance.js. Actual paths may include dates/exercise names and development logs include body fields. Adopt route templates, correlation IDs, latency distributions, retention limits and failure alerts. Browser speed telemetry complements server errors.
- **Recovery.** Backup schedules, restore capability and provider settings remain unknown. Set an acceptable loss window and recovery time. Take managed backups, rehearse restore into isolation, compare row counts and representative totals, then document cutover and rollback. Use additive migrations compatible with the previous API. Keep the last known-good web and API builds available.
- **Student deployment.** Retain static hosting, one Node service and managed PostgreSQL near the API. Use a preview environment with synthetic data. Add spending limits and a manual release gate. Scale vertically or add replicas only after measuring demand and budgeting connections. Introduce a worker or shared cache only on demonstrated need.

## 17. Confirmed defects and evidence

Severity here describes functional impact. Hours are rough standalone repair estimates already represented in §24. B01–03 are local. B04 was reproduced by calculation. B05–12 are source-confirmed deterministic behaviors under the stated conditions.

| ID | Issue | Category | Severity | File Location | Recommended Fix | Effort | Impact |
|---|---|---|---|---|---|---|---|
| B01 | Edit invokes out-of-scope handlers nested in handleAddSet. Browser raised startEditingSet is not defined | Local editor | High | L:265–341,517,568 | Move editor into component scope and test Edit/Save/Cancel | 3–5 h | Restores editing |
| B02 | Draft stores entered numbers without unit. Reopen initializes kg even for pounds | Local units | High | L:33,67–128,147–181 | Store canonical kg or tagged input and migrate legacy ambiguity with confirmation | 4–6 h | Prevents wrong load |
| B03 | Clearing all inputs returns before deleting a previously saved draft | Local persistence | Medium | L:97–111 | Clear acknowledged draft on transition to empty | 2–4 h | Prevents old values returning |
| B04 | Identical sessions can show −50% progression and 0% in coach | Metrics | High | M:105–115,214–224, K:64–123 | Share per-day best comparison and label endpoints | 4–6 h | Consistent progression |
| B05 | Converting drop to normal retains stages used by analytics and PR despite normal flag | Set model | High | L:343–355, M:45, W:211 | Define explicit conversion with user choice and remove stale stages | 4–7 h | Consistent display and history |
| B06 | All-time frequency always returns 0 even with multiple workouts | Metrics | Medium | M:173–199, A:68–75 | Use an explicit span or null and render unavailable | 2–3 h | Accurate frequency |
| B07 | Future logged dates enter current week/month totals without an upper bound | Metrics | Medium | Calendar:47–61, M:149–179 | Cap actuals at user today and distinguish planned dates | 3–5 h | Correct counts |
| B08 | Equal-weight higher-rep normal set wins database ranking but misses PR toast | Records | Medium | L:244–257, W:242–247 | Use authoritative weight/reps comparison | 2–4 h | Consistent feedback |
| B09 | Positive fractional reps pass write validation while PR SQL casts text to integer | Data contract | High | W:54–91,211–227 | Require positive integers in every path and reconcile legacy rows | 4–7 h | Avoid broken records retrieval |
| B10 | Dates are clickable generic divs without keyboard activation | Accessibility | Medium | Calendar:30–44 | Native buttons with full names and selected state | 2–4 h | Keyboard date selection |
| B11 | Invalid model content throws uncoded parser errors and reaches generic 500 instead of mapped 502 | Provider contract | Medium | G:46–74, aiAnalysis:37–46 | Normalize malformed upstream replies | 2–3 h | Actionable recovery |
| B12 | Zero volume draws a positive 3% bar | Visualization | Low | A:99–110 | Draw zero width for zero and keep numeric label | 1 h | Honest chart |

Security vulnerability totals by severity are unavailable. Missing assurance cannot be interpreted as zero findings. Other observations are risks, design limitations or polish and are excluded from the count.

## 18. Missing capabilities and feature choices

Estimates include basic tests for one familiar developer. F1 is included in the core roadmap. F2–F7 are optional additions. The existing calendar, streak, muscle distribution, exercise catalog and estimated maximum already provide foundations.

| ID and tier | User purpose | Data change | Backend | Frontend | Difficulty and hours |
|---|---|---|---|---|---|
| F1 Must Have | Portable history for backup and trust | None | Stream owner-scoped JSON with version and stages | Download and explain units | Medium 6–10 |
| F2 Should Have | Repeat routines without copying completed work | Template and ordered exercise targets | Save/list/apply template to a plan | Start from prior day and confirm | Medium 14–22 |
| F3 Should Have | Rest timer for hands-free pacing | Optional local preference | None | Store end instant, resume after background, optional sound | Easy 4–7 |
| F4 Should Have | Explain progress weekly and spot plateaus | Optional goal/timezone fields | Deterministic matched weeks and minimum comparable sessions | Show baselines, sample counts and trend | Medium 12–20 |
| F5 Nice to Have | RPE or reps in reserve gives effort context | Optional validated per-set effort | Include only comparable values | Optional compact input and trend | Medium 8–14 |
| F6 Future Scope | Offline gym logging during poor reception | Operation IDs, revisions and local pending queue | Idempotent sync with conflicts | Opt-in device storage, pending indicator, PWA shell and logout cleanup | Hard 32–55 |
| F7 Future Scope | Exercise substitutions and weekly plan suggestions | Stable exercise IDs, equipment metadata, plan versions | Filter eligible alternatives deterministically, optional explanation | Review and accept suggestions | Hard 24–40 |

Defer bodyweight charts, supersets, videos, sharing and notifications pending evidence of demand and consent needs. Collect reliable completion, effort and preference data before recovery or deload suggestions. The first profile editor reuses existing fields in task U2.

## 19. Code quality and proposed examples

Consistent named handlers, ESM modules, CSS variables and injected provider fetch make parts easy to follow. L's indentation hides a real scope defect. S mixes transport, account access and domain edits. K imports a route to get pure functions. Move those functions below both consumers and make the HTTP layer translate typed errors. This applies single responsibility and dependency inversion without introducing a framework.

**Example A · shared comparison** after grouping by date, sorting ascending and choosing the highest valid estimate per day. Render null as insufficient history.

```js
function progressionPercent(dailyBests) {
  if (dailyBests.length < 2) return null;
  const first = dailyBests[0];
  const latest = dailyBests.at(-1);
  if (!(first > 0) || !Number.isFinite(latest)) return null;
  return ((latest - first) / first) * 100;
}
```

**Example B · revision-checked replacement** for an existing day. Add revision through a planned migration. Return a conflict on stale version. Handle initial insert with unique-conflict handling and version deletes too. Retain a tombstone or generation ID across delete/recreate. Associate retries with an operation ID in the same transaction.

```sql
UPDATE workouts
SET exercises = $1::jsonb, revision = revision + 1, updated_at = NOW()
WHERE user_id = $2 AND date = $3 AND revision = $4
RETURNING exercises, revision;
```

**Example C · linear chart preparation** in A before mapping rows.

```js
const maximum = daily.reduce((best, day) => Math.max(best, day.volume), 0);
const widthFor = volume => maximum > 0 ? 100 * volume / maximum : 0;
```

Adopt ESLint with undefined-name, unused-import and hooks checks, plus consistent formatting on touched files. Centralize range constants, 12-workout context limit, top-eight display limit and numeric formatting with names and product rationale. Rename generic storage.js to describe HTTP access once imports can migrate. Verify references before retiring starter SVGs, unused CSS or wrappers. No unused dependency is established by a full dependency graph. The two lockfiles reflect separate packages. Keep them synchronized with manifests.

tsconfig.json includes src with allowJs and no checkJs. A successful tsc run provides limited JS assurance and excludes server. Start with JSDoc plus checked JS or small TypeScript modules for Set, DropStage, DayRevision, profile and provider results. Use runtime validation at network boundaries. Convert complex hooks incrementally once contracts settle. A full rewrite has low near-term payoff.

## 20. Recommended architecture

Keep deployment boundaries. Introduce modules only when extracting a tested responsibility.

```text
src/
  app/                 session gate, navigation, error boundaries
  features/workouts/   logger, draft hook, calendar, domain conversions
  features/progress/   records, charts, coach panels
  api/                 HTTP transport, resource clients and contracts
server/
  routes/              HTTP mapping and validation
  services/            mutation rules, metrics, provider adapter
  repositories/        parameterized reads and transactional writes
  migrations/          ordered, reviewed schema changes
  test/                fixtures and integration contracts
```

**Incremental schema.** First retain JSONB, add revision and stable IDs inside arrays, persist draft units and validate canonical stages. Only normalize when measured history reads, multi-session support or conflict complexity justify it. Preserve original date, exercise label and stage order when backfilling. Compare old/new totals and PRs per day, switch reads gradually, retain rollback compatibility.

```mermaid
erDiagram
  USER ||--o{ SESSION : owns
  USER ||--o| PROFILE : configures
  USER ||--o{ DRAFT : saves
  USER ||--o{ MUTATION : deduplicates
  SESSION ||--o{ ENTRY : contains
  EXERCISE ||--o{ ENTRY : identifies
  ENTRY ||--o{ LOGGED_SET : orders
  LOGGED_SET ||--|{ STAGE : records
```

Use UUIDs for mutable entities, unique owner/operation ID for mutations and unique parent/position for ordered children. Store session local date, timezone, optional started/completed timestamps and revision. Preserve one session/day uniqueness until multiple sessions are a deliberate feature. Store kg as bounded decimal and positive integer reps per stage. A normal set has one stage. Keep PRs derived until measurements justify a rebuildable summary.

## 21. Scorecard

Equal weight across evaluated categories. 1–3 indicates little evidence or coverage, 4–6 working foundations with substantial gaps, 7–8 credible implementation with clear limitations, 9–10 sustained verification and operations. These are engineering judgments. Security is excluded from the denominator. **71/130 = 54.6%, rounded to 55/100.**

| Dimension | /10 | Basis |
|---|---:|---|
| Architecture | 7 | Clear deploy boundaries, reverse service-to-route import |
| Frontend | 6 | Lazy views and recovery gate, broken local editor |
| Backend | 6 | Clear mounts and pooling, inconsistent errors and stale writes |
| Database | 6 | Owner/date uniqueness and cascades, few domain constraints |
| Security | N/E | Control inventory only |
| Performance | 6 | Parallel startup and splitting, repeated history reads and quadratic chart |
| Scalability | 5 | Indexed day access, unbounded histories and whole-day writes |
| UI/UX | 6 | Focused navigation, keyboard and feedback gaps |
| AI | 6 | Grounded inputs and mocked tests, conflicting metrics and unbounded history |
| Code quality | 5 | Useful helpers, large logger, limited static checking |
| Testing | 3 | 13 narrow tests, central user journeys uncovered |
| Documentation | 4 | Deployment notes, missing setup, domain rules and recovery guide |
| Production readiness | 4 | Health and timings exist, restore, revision parity and write integrity unresolved |
| Portfolio | 7 | Substantial end-to-end domain work with concrete trade-offs |

## 22. Interview preparation

For product engineering interviews, demonstrate one logged drop set from form to SQL to chart. Explain the data model trade-off and the conflicting metric fixture. A reproducible failure, corrected contract and regression test would strengthen the project more than another dashboard.

1. **What defines a workout?** A unique owner/date row. Two visits on one day merge in the current model.
2. **Why JSONB?** It preserves nested order and makes day reads simple. Fine-grained writes and historical aggregation require more work.
3. **Where does rendering begin?** main.jsx mounts StrictMode and App. AuthProvider controls identity and the gate selects login, retry or dashboard.
4. **Why no router?** D stores three tab choices locally. That is simple but loses deep links and browser navigation.
5. **How is startup accelerated?** Lazy loading defers feature code. Session restoration overlaps day loading and the UI waits for verified identity.
6. **What does bootstrap return?** The selected exercises and date lists from one statement. The month subset is derived in JavaScript.
7. **How are duplicate reads handled?** S shares outstanding bearer-authenticated GET promises by URL and identity, then releases them.
8. **How does the server identify the owner?** Middleware verifies signed identity and routes pass req.userId to SQL. The date identifies a day within that owner.
9. **How does session recovery work?** AuthContext retains state for temporary verification failures, offers retry and handles confirmed invalid sessions separately.
10. **What does logout do?** The server clears the cookie and the client clears local identity. Define broader revocation policy separately.
11. **How are passwords handled?** Signup hashes with bcryptjs and login compares the submitted value against the stored hash.
12. **What happens when the final set disappears?** S drops the empty exercise. W deletes the day if the replacement list is empty.
13. **How can two saves conflict?** Both clients can derive replacements from one snapshot. A revision predicate and conflict handling protect later edits.
14. **Why stable set IDs?** A positional index can point to a different set after deletion or reordering.
15. **How do drops affect volume?** Sum weight times reps per stage and count the parent once.
16. **How is a PR different from estimated strength?** W ranks actual stage load then reps. M estimates a possible maximum using a formula.
17. **What calculation failed review?** Identical sessions yielded −50% in Analytics because it compared first and last sets. The coach used daily bests and returned zero.
18. **How does the streak work?** Check today or the preceding eligible day and walk backward through a date set, skipping Sundays.
19. **Why can a passing build miss Edit?** Transpilation accepts the unresolved callback reference. The existing TS configuration does little JS checking. A click test exposed it.
20. **What would you index first?** The unique owner/date constraint already supports the key lookup. Measure real plans before adding another index.
21. **How would you support more users?** Bound reads, measure pool waits and budget connections across replicas. Introduce summaries only for expensive repeated aggregates.
22. **Which AI inputs are personal?** Recent training history, computed progression and optional training preferences. The input mapper limits profile fields.
23. **How do you validate the model?** The current parser checks JSON shape and suggestion count. Add evidence checks, length bounds and a deterministic fallback.
24. **How do you distinguish cold start from slow SQL?** Compare first and repeated browser requests with process startup, database initialization and route/query timings.
25. **How would you release a schema change?** Add compatible fields, rehearse restore, backfill and compare totals, switch reads and remove legacy paths only after verification.

## 23. Resume wording

Use only statements matching personal contributions. Discuss deployment verification and unpublished work separately.

- Built a React and Express workout tracker backed by PostgreSQL, supporting calendar-based history, normal sets and multi-stage drop sets.
- Implemented SQL ranking for exercise records and stage-level training volume calculations.
- Integrated optional AI summaries using computed workout history, selected profile fields and structured response parsing.
- Split dashboard features into lazy-loaded modules and combined startup workout reads into a single PostgreSQL statement.

## 24. Prioritized implementation roadmap

P0 blocks release of affected functionality, P1 addresses important reliability or usability, P2 follows measured need, P3 is discretionary. Hours include implementation and focused checks by one developer familiar with the code. Dependencies override phase order. Start O1/O2 immediately and introduce O3 alongside fixes. Governance estimates exclude independent specialist work, hosting wait time and third-party charges.

**Core scope including F1 export is 168–286 hours.** Optional F2–F7 add 94–158 hours, for **262–444 hours** if all are selected. Estimates overlap with standalone defect estimates in §17. Count each roadmap row once.

**Ten highest-value actions in suggested order**

1. O1 — establish which build users receive.
2. F01 — restore Edit and cover the click.
3. O2 — prove recovery before changing persisted formats.
4. F03 — canonicalize sets and integer reps.
5. F02 — protect concurrent saves and retries.
6. F04 — preserve draft units and clear ordering.
7. F05 — make progress and records agree.
8. O3 — automate the core journey and undefined-name checks.
9. U1 — make date selection and logging keyboard accessible.
10. P3a — fix the chart scale and zero values.

### Phase 1 · Critical fixes

| ID | Issue and recommended change | Affected files | Priority | Difficulty | Hours | Depends on | Impact | Acceptance criteria |
|---|---|---|---|---|---:|---|---|---|
| F01 | Restore editing and add regression coverage | L:265–341 | P0 | Easy | 4–6 | None | Historical corrections | Normal and staged edits save, cancel and reopen without exceptions |
| F02 | Prevent stale replacement using stable IDs, revision checks and retry IDs | S:103, W:289, db.js, D | P0 | Hard | 18–30 | O2 before rollout | Preserve concurrent work | Two writers merge or receive conflict, replay applies once, deletion cannot resurrect a stale day |
| F03 | Canonicalize stages, integer reps, exercise identity and conversion with legacy reader | W:54, L:184–438, S | P0 | Medium | 10–16 | F01 | Trustworthy sets and PR reads | B05/B09 pass, partial stages flag errors, legacy fixtures reconcile |
| F04 | Version drafts, preserve units and dirty input, serialize clear and save | L:67–181, W:94–169, S | P0 | Medium | 9–15 | F03 | Reliable resume | B02/B03 pass even after late responses, close and reopen |
| F05 | Unify session bests, PR ties, time windows and all-time denominator | M, K, W:211, A, L | P0 | Medium | 12–20 | F03 | Comparable metrics | B04/B06/B07/B08 pass, two equal sessions show 0%, sparse data shows unavailable |
| F06 | Document identity lifecycle, data retention, deletion, provider disclosure and independent assurance gate | auth.js, AuthContext, middleware, DEPLOYMENT.md | P1 | Medium | 8–14 | None | Account governance | Owner approves lifecycle and privacy policy, assurance scope and release criteria recorded |

### Phase 2 · Refactoring

| ID | Issue and recommended change | Affected files | Priority | Difficulty | Hours | Depends on | Impact | Acceptance criteria |
|---|---|---|---|---|---:|---|---|---|
| R1 | Separate editor, stage controls and draft hook, bind async results to date and clean timers | L, D, Calendar, StreakCard | P1 | Medium | 8–14 | F01,F04 | Simpler state | Rapid date changes, midnight, close and overlapping notifications behave predictably |
| R2 | Extract shared metrics, validation and typed contracts, remove unused helpers and format touched code | M, K, W, S, tsconfig.json | P1 | Medium | 10–16 | F05 | Less drift | One formula implementation, invalid payload fixture fails checks, lint catches undefined handlers |
| R3 | Normalize domain, parser, profile and provider errors with stable codes and one body read | index.js, routes, G, S | P1 | Medium | 5–9 | None | Predictable recovery | B11 passes and invalid input, conflict, unavailable and throttled errors are distinct |

### Phase 3 · Performance

| ID | Issue and recommended change | Affected files | Priority | Difficulty | Hours | Depends on | Impact | Acceptance criteria |
|---|---|---|---|---|---:|---|---|---|
| P1a | Measure cold/warm journeys, pool wait, query plans and index usage | db.js, middleware, DEPLOYMENT.md | P1 | Medium | 5–9 | O1 | Target measured delays | Record sample sizes, p50/p95 and bytes for startup, save and analytics |
| P2a | Reuse save result, fetch narrow records and bound date/history responses compatibly | D, L, W, S | P2 | Medium | 8–14 | F02,P1a | Fewer reads | Single save avoids repeated full PR scans, older clients pass contract tests |
| P3a | Compute chart scale once, fix zero bars and bound long series | A, C, M, K | P1 | Easy | 4–7 | F05 | Correct cheaper charts | B12 passes, maximum computed once, older dates remain reachable |

### Phase 4 · UI and accessibility

| ID | Issue and recommended change | Affected files | Priority | Difficulty | Hours | Depends on | Impact | Acceptance criteria |
|---|---|---|---|---|---:|---|---|---|
| U1 | Accessible calendar, modal, inputs and tab state, phone save flow, retry and undo | Calendar, L, D, App.css, index.css | P1 | Medium | 10–18 | F01 | Usable logging | B10 passes, Escape returns focus, 320 px and zoom preserve actions, failures retain input |
| U2 | Profile form, first-use guidance, meaningful PR links and chart labels | LoginPage, PRTracker, A, C, S, profile.js | P2 | Medium | 8–14 | F05 | Understandable progress | Preferences round-trip, empty states guide logging, units and comparison dates visible |

### Phase 5 · Advanced capabilities

| ID | Issue and recommended change | Affected files | Priority | Difficulty | Hours | Depends on | Impact | Acceptance criteria |
|---|---|---|---|---|---:|---|---|---|
| A1 | Bound AI input/output, deadline, quota, evidence validation and deterministic fallback | G, K, aiAnalysis, C | P1 | Medium | 12–20 | F05,R3,F06 | Bounded spend and grounded advice | Timeout and invalid output retain charts, repeated unchanged requests coalesce, evidence matches fixtures |
| A2 | Implement F1 versioned export | W, S, D | P1 | Medium | 6–10 | F03 | Portability | Export reproduces sample totals including stages and dates |

### Phase 6 · Production readiness

| ID | Issue and recommended change | Affected files | Priority | Difficulty | Hours | Depends on | Impact | Acceptance criteria |
|---|---|---|---|---|---:|---|---|---|
| O1 | Identify released builds, verify public domain, API revision and rollback destination | vercel.json, render.yaml, DEPLOYMENT.md | P0 | Easy | 2–4 | None | Release confidence | Public asset and API identifiers match intended commit |
| O2 | Introduce migrations, managed backup and restore rehearsal | db.js, proposed migrations, DEPLOYMENT.md | P0 | Medium | 8–14 | None | Recoverability | Restore succeeds in isolation, clean and upgraded schemas agree |
| O3 | Pin runtime and installs, gate CI on lint, type checks, builds, API and browser journeys | manifests, locks, tests, proposed CI | P1 | Medium | 14–24 | None | Catch regressions | Clean checkout passes, deliberate editor regression fails CI |
| O4 | Readiness, draining, redacted monitoring, deployment guide and environment template | index.js, middleware, DEPLOYMENT.md, proposed README | P1 | Medium | 7–12 | O1,O2 | Operable service | Readiness follows DB, shutdown drains, alerts tested and setup reproducible |

### Implementation checklist

- [ ] **F01** Restore editing and add regression coverage
- [ ] **F02** Prevent stale replacement using stable IDs, revision checks and retry IDs
- [ ] **F03** Canonicalize stages, integer reps, exercise identity and conversion with legacy reader
- [ ] **F04** Version drafts, preserve units and dirty input, serialize clear and save
- [ ] **F05** Unify session bests, PR ties, time windows and all-time denominator
- [ ] **F06** Document identity lifecycle, data retention, deletion, provider disclosure and independent assurance gate
- [ ] **R1** Separate editor, stage controls and draft hook, bind async results to date and clean timers
- [ ] **R2** Extract shared metrics, validation and typed contracts, remove unused helpers and format touched code
- [ ] **R3** Normalize domain, parser, profile and provider errors with stable codes and one body read
- [ ] **P1a** Measure cold/warm journeys, pool wait, query plans and index usage
- [ ] **P2a** Reuse save result, fetch narrow records and bound date/history responses compatibly
- [ ] **P3a** Compute chart scale once, fix zero bars and bound long series
- [ ] **U1** Accessible calendar, modal, inputs and tab state, phone save flow, retry and undo
- [ ] **U2** Profile form, first-use guidance, meaningful PR links and chart labels
- [ ] **A1** Bound AI input/output, deadline, quota, evidence validation and deterministic fallback
- [ ] **A2** Implement F1 versioned export
- [ ] **O1** Identify released builds, verify public domain, API revision and rollback destination
- [ ] **O2** Introduce migrations, managed backup and restore rehearsal
- [ ] **O3** Pin runtime and installs, gate CI on lint, type checks, builds, API and browser journeys
- [ ] **O4** Readiness, draining, redacted monitoring, deployment guide and environment template
- [ ] Complete independent security assurance and resolve release-blocking findings before wider use.
- [ ] F2 Validate demand for reusable templates.
- [ ] F3 Add a rest timer if users leave the app between sets.
- [ ] F4 Add matched weekly reports after F05.
- [ ] F5 Add optional effort tracking after F03.
- [ ] F6 Evaluate opt-in offline sync after F02 and F06.
- [ ] F7 Evaluate substitutions and planning after stable exercise IDs and profile support.

## 25. Final recommendations

Approve a small correctness milestone first. Its demo should edit a historical drop set, restore a pounds draft, handle two simultaneous saves and show identical progress across dashboard and coach. Verify the public release and rollback path before expanding access. Keep the monolith, measure the actual slow journey, and fund only changes that address a recorded constraint.

## 26. Commands, results and limitations

| Check | Result |
|---|---|
| git status --short --branch, git ls-files, git rev-parse --short HEAD, targeted git show | Identified current revision, tracked tree and unpublished work. HEAD lacks the local edit handlers |
| Recursive rg and targeted Get-Content reads | Reviewed application sources, route mounts, SQL, styles, tests, manifests and deployment guidance. Excluded generated trees, installed packages and irrelevant binary assets from source review |
| npm.cmd test --prefix server | 13 passed, 0 failed. Mocked/pure checks, no database writes |
| node node_modules/typescript/bin/tsc --noEmit --incremental false | Completed without diagnostics under the limited src configuration |
| Vite JavaScript build with configLoader runner and build.write false | Succeeded in memory, 45 modules. Avoided replacing dist. Existing build entry matched the in-memory entry filename |
| Lint | No configured lint command or tracked ESLint/Prettier configuration. No packages installed |
| Node ESM fixture calling calculateMetrics and buildWorkoutContext | Reproduced B04 with two identical days, 900 combined volume |
| Loopback fixture server and browser | First isolated connection timed out. Second loopback preview rendered login, dashboard and logger. Clicking Edit reproduced B01. No real account or database involved |

Evidence includes static reasoning, fresh checks above and explicitly dated prior deployment observations. No production database inspection, migration, load test, live provider call, vulnerability discovery, advisory scan, cross-account manipulation or complete device/accessibility certification. Hosting configuration, traffic, backups, production revision, provider accuracy and actual operating costs remain unverified. Mermaid source is included for a compatible Markdown viewer. Estimates and proposed snippets are planning aids. The report is the sole project artifact created for this audit.
