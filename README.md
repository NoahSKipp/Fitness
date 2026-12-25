# Anvil — Unified Fitness & Nutrition Platform

A self-hosted, dark-mode-first PWA, Android and iPhone app combining **nutrition & AI meal logging** with a **strength training logger, routine builder, PR engine, and analytics suite**, backed by a **first-class OpenAPI 3.1 REST API** with scoped API keys.

## Quick Start (Docker Compose)

```bash
cp .env.example .env   # optional — sensible defaults are provided for local testing
docker compose up --build
```

- **App (PWA):** `http://localhost:3000`
- **Interactive API Docs (Scalar):** `http://localhost:3000/api/docs`
- **OpenAPI 3.1.0 Spec JSON:** `http://localhost:3000/api/openapi.json`
- **Health Check:** `http://localhost:3000/health`

Database migrations and idempotent seeding of **119+ exercises** and staple whole foods run automatically when the container starts.

## Key Capabilities

### Nutrition & AI Module
- Daily calorie ring & macro/micro progress bars (`Protein`, `Carbs`, `Fat`, `Fiber`, `Sugar`, `Sodium`) with **training-day vs. rest-day targets** (auto-detected when a workout is completed).
- Categorized meal slots (`Breakfast`, `Lunch`, `Dinner`, `Snacks`), hydration tracking, body weight, body fat %, and circumference logs.
- Unified food search across local DB, **OpenFoodFacts**, and **USDA FoodData Central** with local Postgres caching.
- Mobile camera **barcode scanning** (`html5-qrcode`) with manual EAN/UPC fallback.
- Custom foods, **multi-ingredient recipes** with automatic per-serving macro math, and Quick Add.
- **Provider-agnostic AI meal logger** supporting natural language, voice dictation, and photo upload (`Gemini API`, `OpenAI-compatible`, or local `Ollama` vision/text models).

### Workout Tracking & Analytics
- **119+ pre-seeded exercises** covering all muscle groups, equipment types, and tracking modes (`weight_reps`, `bodyweight_reps`, `assisted_bodyweight`, `duration`, `distance_duration`) + custom exercises.
- **Collapsible Routine Folders**, drag-and-drop reordering, color-coded **Supersets**, per-exercise **Rest Timers**, duplicate/archive/delete.
- **Active Workout Logger:** persisted to `localStorage` and synced to Postgres drafts; ghost previous values (1-tap fill & check), set types (`Normal`, `W`, `F`, `D`), `RPE`/`RIR` toggle, auto-rest timer with chime & vibration, exercise swap/reorder, inline **Barbell Plate Calculator**, and finish-time **"Update routine with new values?"** sync prompt.
- **Auto-PR Engine:** Detects `heaviest_weight`, `best_1rm` (Epley), `best_set_volume`, and `best_session_volume`.
- **Analytics:** Estimated 1RM progression (Epley & Brzycki), session tonnage, weekly muscle sets bar & balance radar, consistency heatmap/streaks, and unified calorie-vs-body-weight-vs-strength charts. Hover or tap a muscle on the body map for its own figures.
- **Breaks:** Set time off with an optional reason and end date. It shows on your profile, can be posted, and keeps your streak.

## AI-First API & Scoped API Keys

Create scoped API keys (`anv_...`) in **Settings → Scoped API Keys**. Available scopes:
`nutrition:read`, `nutrition:write`, `workouts:read`, `workouts:write`, `routines:read`, `routines:write`, `analytics:read`, `metrics:read`, `metrics:write`.

### Example: External AI Coach Creating a Routine with Supersets

```bash
curl -X POST http://localhost:3000/api/v1/routines \
  -H "Authorization: Bearer anv_your_prefix_and_secret" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Upper Power A",
    "folder_name": "PPL Split",
    "exercises": [
      {
        "exercise_slug": "barbell-bench-press",
        "superset_id": 1,
        "rest_timer_seconds": 150,
        "sets": [
          { "set_type": "warmup", "target_weight_kg": 60, "target_reps": 8 },
          { "set_type": "normal", "target_weight_kg": 100, "target_reps": 5, "target_rpe": 8 }
        ]
      },
      {
        "exercise_slug": "barbell-bent-over-row",
        "superset_id": 1,
        "rest_timer_seconds": 120,
        "sets": [
          { "set_type": "normal", "target_weight_kg": 80, "target_reps": 8, "target_rpe": 8 }
        ]
      }
    ]
  }'
```

### Example: Fetching 30-Day Analytics

```bash
curl -H "Authorization: Bearer anv_your_key" \
  "http://localhost:3000/api/v1/workouts/analytics/summary?days=30"
```

## Development

```bash
pnpm install
docker compose up -d postgres
pnpm --filter @anvil/shared build
pnpm db:migrate && pnpm db:seed
pnpm dev
```

## Tests

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Running it for the public

Set these before strangers can sign up:

1. `HOSTED_SERVICE=true`. The server then refuses to start while any of the points below is missing.
2. `JWT_SECRET` and `APP_ENCRYPTION_KEY`: two different random values, for example from `openssl rand -hex 32`. Keep a copy of the second one; stored API keys can't be read without it.
3. Your own `POSTGRES_PASSWORD`, also inside `DATABASE_URL`, and a database that can't be reached from the internet.
4. `PUBLIC_BASE_URL=https://your-address`. Put a reverse proxy with a certificate in front, and let nobody reach the app's own port directly.
5. `ADMIN_EMAILS=your@address`, then create that account first, before you announce the server.
6. An email service, in the app under Settings, Server Admin, Email. Any SMTP service works. New accounts then have to confirm their address with a code, and people can reset a forgotten password.
7. Back up the database regularly.

Look at Settings, Server Admin, Reports & Accounts now and then: there you remove reported posts and suspend accounts.

If your proxy or CDN has a public address, add its ranges to `TRUST_PROXY`. Otherwise all visitors look like one and share the login limits.

## Android & Google Play

Two build flavors exist: `selfhost` (sideload APK with in-app updater and watch installer) and `play` (no self-update, no install permission, third-party exercise media removed). See [docs/PLAY_STORE_READINESS.md](docs/PLAY_STORE_READINESS.md) for the submission checklist and [docs/PRIVACY_POLICY_TEMPLATE.md](docs/PRIVACY_POLICY_TEMPLATE.md) for the policy you must host.

## iPhone

Every release has an `anvil-vX.Y.Z.ipa` for iOS 16.4 or newer. Apple only lets apps in through a store, and Anvil is not in the App Store, so it is installed with [SideStore](https://sidestore.io) or [AltStore](https://altstore.io), which sign it with your own Apple account:

1. Set up SideStore or AltStore on the iPhone.
2. Add this source there: `https://github.com/NoahSKipp/Fitness/releases/latest/download/altstore.json`
3. Install Anvil from it. New versions then show up in the store, and **Settings → App Updates & Server** in Anvil opens them there too.

With a free Apple account the store has to renew the app every 7 days, which it does by itself while it can run. Depending on the account, a sideloaded copy may be signed without Apple Health; Anvil says so in its settings.

The native code is in `apps/web/ios/App`: `App` (the app and its plugins, the same interfaces as on Android), `Widgets` (home screen widgets and the workout on the lock screen) and `Shared`. The release workflow builds it on a Mac; started without a tag it also tries the app in a simulator and keeps the screenshots.
