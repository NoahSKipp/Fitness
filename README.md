# Anvil — Unified Fitness & Nutrition Platform

A self-hosted, dark-mode-first PWA and Android app combining **nutrition & AI meal logging** with a **strength training logger, routine builder, PR engine, and analytics suite**, backed by a **first-class OpenAPI 3.1 REST API** with scoped API keys.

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
- **Analytics:** Estimated 1RM progression (Epley & Brzycki), session tonnage, weekly muscle sets bar & balance radar, consistency heatmap/streaks, and unified calorie-vs-body-weight-vs-strength charts.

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

## Android & Google Play

Two build flavors exist: `selfhost` (sideload APK with in-app updater and watch installer) and `play` (no self-update, no install permission, third-party exercise media removed). See [docs/PLAY_STORE_READINESS.md](docs/PLAY_STORE_READINESS.md) for the submission checklist and [docs/PRIVACY_POLICY_TEMPLATE.md](docs/PRIVACY_POLICY_TEMPLATE.md) for the policy you must host.
