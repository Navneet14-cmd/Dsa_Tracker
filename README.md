# DSA Tracker

One Android app for all your DSA progress: LeetCode, GitHub, the NeetCode 150 and takeUforward's Commit45 challenge, with spaced-repetition reviews. React Native (Expo) on the phone, Express + TypeScript + Prisma (Postgres) on your own machine.

- **Mobile** (`mobile/`): React Native, Expo SDK 58, TypeScript, Zustand, SecureStore, Axios.
- **Backend** (`src/`): Node 20+, Express 4, Prisma 5, PostgreSQL, zod 4. Needs no AI.

| Source | How it gets in |
|---|---|
| LeetCode | Automatic, from your public profile: stats and your latest 20 accepted submissions, every 30 minutes or on demand |
| GitHub | Automatic, from your public profile: commits, activity and repos |
| NeetCode 150 | Status is worked out from your problem log; tick by hand or bulk-select past solves |
| Solution repos | Automatic, from repos that NeetCode's GitHub Sync or [TUFHub](https://github.com/Arora-Sir/TUFHub) push to |
| Commit45 | Paste the day's problems (takeUforward doesn't publish them), then tick them, or let a TUFHub repo tick them |

**Install the app:** download the APK from [Releases](https://github.com/Navneet14-cmd/Dsa_Tracker/releases), then set your server's address on the login screen.

**Running it on a home server?** See [docs/WINDOWS_SETUP.md](docs/WINDOWS_SETUP.md) for an always-on Windows laptop with Postgres, pm2, a boot task, daily backups and Tailscale.

---

## Quick start

```bash
# 1. Start Postgres (creates the dsatracker and dsatracker_test databases)
docker compose up -d db            # or: npm run db:up

# 2. Configure the backend
cp .env.example .env               # defaults match docker-compose; set JWT_SECRET

# 3. Install, migrate, seed
npm install
npx prisma migrate deploy          # or `npm run prisma:migrate` while developing the schema
npx prisma db seed                 # idempotent; safe to re-run at any time

# 4. Run the API (http://localhost:3000)
npm run dev

# 5. Run the app (separate terminal)
cd mobile
cp .env.example .env               # set EXPO_PUBLIC_API_URL for a physical device
npm install
npx expo start                     # i = iOS simulator, a = Android emulator
```

Other scripts:

| Command | What it does |
|---|---|
| `cd mobile && npm test` | Component tests that use every screen against a fake server |
| `npm test` | Integration + unit tests (Vitest + supertest) against `TEST_DATABASE_URL` |
| `npm run typecheck` | `tsc --noEmit` over server, seed and tests (strict) |
| `npm run build` / `npm start` | Clean and compile `src/` to `dist/` / run the build |
| `pm2 start ecosystem.config.js` | Run the build under pm2 (see `docs/WINDOWS_SETUP.md`) |
| `npm run db:down` | Stop the docker Postgres |

**Tests** reset the test database (drop, migrate, seed) at the start of every run. The setup refuses to touch a database whose name doesn't contain `test`. With docker-compose the default `TEST_DATABASE_URL` already points at `dsatracker_test`.

> If your Postgres volume was created before `docker/postgres-init` existed, create the test DB once: `docker compose exec db createdb -U dsa dsatracker_test`.

---

## Environment variables

Backend (`.env`, see `.env.example`):

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | — (required) | Postgres connection string |
| `TEST_DATABASE_URL` | `postgresql://dsa:dsa@localhost:5432/dsatracker_test` | Used by `npm test`; name must contain `test` |
| `PORT` | `3000` | |
| `HOST` | `0.0.0.0` | Listen address; the startup log prints the LAN / Tailscale URLs |
| `NODE_ENV` | `development` | `production` hides internal error details |
| `JWT_SECRET` | — (required) | Long random string |
| `JWT_EXPIRES_IN` | `7d` | `ms` format (`12h`, `30d`) or seconds |
| `BCRYPT_ROUNDS` | `10` | |
| `CORS_ORIGINS` | empty | Comma-separated browser origins, or `*`. Empty = any origin in dev, none in production. Native apps send no `Origin` and are never blocked |
| `TRUST_PROXY` | `0` | Reverse-proxy hops to trust (affects client IP for rate limiting) |
| `AUTH_RATE_LIMIT_MAX` / `AUTH_RATE_LIMIT_WINDOW_MS` | `20` / `900000` | Per IP, for register / login / change-password |
| `SYNC_INTERVAL_MINUTES` | `30` | Minutes between automatic syncs; `0` = only on demand |
| `GITHUB_TOKEN` | empty | Optional, read-only. Raises GitHub's limits. Server `.env` only |
| `BACKUP_DIR` | empty | Windows: folder for daily backups |
| `AI_PROVIDER` | `rules` | `rules`, `ollama` or `anthropic` |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | |
| `OLLAMA_MODEL` | `qwen2.5:7b` | `qwen2.5:3b` / `llama3.2:3b` on 8 GB RAM machines |
| `OLLAMA_TIMEOUT_MS` | `150000` | Per request; local CPU inference is slow |
| `ANTHROPIC_API_KEY` | empty | Required for `AI_PROVIDER=anthropic` (otherwise those calls fall back to rules) |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | Recommendations (with web search) |
| `ANTHROPIC_FAST_MODEL` | `claude-haiku-5-5` | Weakness analysis and study plans |
| `ANTHROPIC_TIMEOUT_MS` | `60000` | Per request, including web searches |
| `AI_WEB_SEARCH_MAX_USES` | `3` | Web searches per Claude recommendation |
| `AI_RATE_LIMIT_MAX` / `AI_RATE_LIMIT_WINDOW_MS` | `30` / `3600000` | Per user, across `/ai/*` |

Mobile (`mobile/.env`): `EXPO_PUBLIC_API_URL` sets the default server address when developing. The address can always be changed in the app (Settings > Server, or **Server** on the login screen).

---

## API

All endpoints except `/health`, `/auth/register` and `/auth/login` need `Authorization: Bearer <token>`.

### Conventions

Success responses have `"status": "success"`. **Every** error has the same shape:

```json
{
  "status": "error",
  "statusCode": 400,
  "code": "VALIDATION_ERROR",
  "message": "Password must be at least 8 characters long",
  "errors": [{ "field": "password", "message": "Password must be at least 8 characters long" }]
}
```

`message` is always safe to show to users (for validation errors it's the first issue). Codes you may see:

| Status | Codes |
|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_REFERENCE` (unknown topic/pattern id), `INVALID_JSON`, `INVALID_CREDENTIALS` (wrong current password) |
| 401 | `UNAUTHORIZED`, `INVALID_CREDENTIALS` |
| 404 | `NOT_FOUND`, `ROUTE_NOT_FOUND` |
| 409 | `CONFLICT` (e.g. email taken), `DUPLICATE_PROBLEM`, `ALREADY_COMPLETED` |
| 429 | `RATE_LIMITED` |
| 5xx | `INTERNAL_ERROR`, `AI_NOT_CONFIGURED`, `AI_UNAVAILABLE`, `AI_UPSTREAM_ERROR`, `AI_BAD_RESPONSE`, `AI_REFUSED`, `AI_TIMEOUT` |

Ids are validated (`[A-Za-z0-9_-]{1,64}`). Endpoints that count by calendar day take an optional `tz` query param (IANA zone such as `Asia/Kolkata`; default `UTC`).

### Health

`GET /health` → `{ "status": "ok", "timestamp": "...", "database": "connected", "uptime": 12.3 }`

### Auth

| Method & path | Body | Response |
|---|---|---|
| `POST /auth/register` | `{ email, password (8–72 chars), name? }` | `201 { token, user }` · `409` if the email is taken |
| `POST /auth/login` | `{ email, password }` | `200 { token, user }` · `401` |
| `GET /auth/me` | — | `{ user }` |
| `PATCH /auth/me` | `{ name: string \| null }` | `{ user }` |
| `POST /auth/change-password` | `{ currentPassword, newPassword }` | `{ message, token }` (fresh token) · `400` if `currentPassword` is wrong |

`user` is `{ id, email, name, createdAt }`. Emails are trimmed and lower-cased.

```bash
curl -X POST localhost:3000/auth/register -H 'content-type: application/json' \
  -d '{"email":"ann@example.com","password":"password123","name":"Ann"}'
```

### Taxonomy

- `GET /topics` → `{ topics: [{ id, name }] }`
- `GET /patterns` → `{ patterns: [{ id, name, topicIds: [...] }] }`

### Problems

**`POST /problems`**

```json
{
  "leetcodeNumber": 1,
  "title": "Two Sum",
  "difficulty": "EASY",
  "topicIds": ["<topicId>"],
  "patternIds": ["<patternId>"],
  "timeTakenMins": 12,
  "dateSolved": "2026-11-10T09:30:00.000Z",
  "solvedAlone": true,
  "notes": null,
  "needsRevision": true,
  "confidence": 4
}
```

→ `201 { problem }`, where `problem` has all the fields plus `topics: [{ topic: { id, name } }]`, `patterns: [{ pattern: { id, name } }]` and `revisions: [...]`.

- Unknown `topicIds`/`patternIds` → `400 INVALID_REFERENCE`, and nothing is inserted.
- **One entry per LeetCode number per user.** Logging the same number again → `409 DUPLICATE_PROBLEM` with `existingProblemId`. Log a re-solve as an attempt on that entry (below); the app offers "Log re-attempt" / "Open existing".
- `dateSolved` can't be in the future. With `needsRevision: true` the first review is due 1 day after `max(dateSolved, now)`, so back-dated logs are never created already overdue.

**`GET /problems`**: query `page` (1), `limit` (10, max 100), `topicId`, `patternId`, `difficulty`, `startDate`, `endDate`, `search` (a number matches `leetcodeNumber`; otherwise case-insensitive title match).
→ `{ problems: [...], pagination: { page, limit, total, totalPages } }`

- `GET /problems/:id` → `{ problem }`
- `PATCH /problems/:id`: any subset of the create fields → `{ problem }`. `topicIds`/`patternIds` replace the tags when present. `needsRevision: true` schedules a review if none is pending; `false` removes pending reviews; omitting it leaves revisions alone.
- `DELETE /problems/:id` → `{ message }`

**Re-attempts**

| Method & path | Body | Response |
|---|---|---|
| `POST /problems/:id/attempts` | `{ timeTakenMins, solvedAlone, confidence: 1-5, notes?, attemptedAt? }` | `201 { attempt, problem: { id, leetcodeNumber, title, confidence, needsRevision }, completedRevision \| null, nextRevision \| null }` |
| `GET /problems/:id/attempts` | — | `{ attempts: [...] }`, newest first |
| `DELETE /problems/:id/attempts/:attemptId` | — | `{ message }` |

An attempt sets the problem's confidence to the attempt's confidence. If a review is due, the attempt completes it, rated from that confidence (1 = again, 2 = hard, 3–4 = good, 5 = easy). Attempts count toward the streak and heatmap.

Other users' problems always return `404`.

### Revisions (spaced repetition)

The default ladder is **1 → 3 → 7 → 14 → 30 days**, then the problem graduates (`needsRevision` becomes `false`).

| Method & path | Body / query | Response |
|---|---|---|
| `GET /revisions/due` | — | `{ limit, completedToday, remainingToday, revisions: [{ id, scheduledFor, intervalDays, nextIntervals: { again, hard, good, easy }, problem: { id, leetcodeNumber, title, difficulty, confidence } }] }`. `nextIntervals` = days each rating would schedule (`null` = graduates) |
| `DELETE /revisions/easy` | — | `{ removed }`: takes every Easy problem out of the queue; finished reviews stay |
| `GET /revisions/upcoming` | `?tz=` | `{ timeZone, data: { today, tomorrow, thisWeek, later } }`, grouped by the real scheduled day in `tz` (`today` = later today, `thisWeek` = 2–7 days) |
| `POST /revisions/:id/complete` | `{ rating?: "again" \| "hard" \| "good" \| "easy", confidence?: 1-5 }` | `{ revision, nextRevision \| null, problem: { id, confidence, needsRevision }, graduated }` |
| `POST /problems/:id/revision` | `{ dueInDays?: 0-365 }` (default 1) | `201 { created: true, revision }`, or `200 { created: false, revision }` if one is already pending |
| `DELETE /problems/:id/revision` | — | `{ removedPendingRevisions }` (also sets `needsRevision: false`) |
| `GET /problems/:id/revisions` | — | `{ problem, revisions: [...], attempts: [...], stats: { completedCount, pending, lastCompletedAt, lastRating, ratings: { again, hard, good, easy }, attemptCount } }` |

How the rating picks the next interval:

| Rating | Next interval | Problem confidence |
|---|---|---|
| `again` | back to 1 day | −1 |
| `hard` | repeat the current step | unchanged |
| `good` (default when no body) | next step on the ladder | unchanged |
| `easy` | skip one step (graduates from 14 days) | +1 |

`confidence` 1–5 can be sent instead of `rating` (1 = again, 2 = hard, 3–4 = good, 5 = easy) and is then stored as the problem's confidence. Completion is a conditional update inside a transaction, so completing the same revision twice (e.g. a double tap) returns `409 ALREADY_COMPLETED` and never creates two follow-ups.

```bash
curl -X POST localhost:3000/revisions/<id>/complete -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"rating":"hard"}'
```

### Tracker

Synced and hand-ticked solves leave `timeTakenMins`, `confidence` and `solvedAlone` as `null` ("needs details"), and averages skip them. Past solves have `dateSolved: null` and stay off the streak and heatmap. The same problem solved on the same calendar day is one solve, whichever sources report it; on a later day it's a re-attempt.

| Method & path | Body | Response |
|---|---|---|
| `GET /home` | — | Everything on the home screen, plus the dates reminders are planned from |
| `GET /settings` · `PATCH /settings` | `{ leetcodeUsername?, githubUsername?, timeZone?, syncedReviews?, dailyReviewLimit? }` | `{ settings, easyPendingReviews, repos, sync }` |
| `POST /settings/repos` · `DELETE /settings/repos/:id` | `{ repo }` (owner/name or link) | `{ repo }` |
| `POST /sync` | `{ sources?: ["leetcode", "github", "repos"] }` | `{ results: [{ source, ok, error, added, reattempts }] }` |
| `GET /sync/leetcode` · `GET /sync/github` | — | `{ username, data, lastSuccessAt, lastError }` |
| `GET /lists/neetcode-150` | — | `{ summary, topics, nextUp, problems: [{ status, ... }] }` |
| `POST /lists/:slug/problems/:id/solve` | — | `{ outcome: "created" \| "attempt" \| "already" }` |
| `POST /lists/:slug/bulk-solved` | `{ ids }` | `{ added, alreadyLogged }` |
| `GET /commit45` | — | `{ summary: { day, points, streak, missed, ... }, days }` |
| `POST /commit45/parse` | `{ text }` | `{ problems: [{ title, url, match }] }` (preview) |
| `PUT /commit45/days/:day` | `{ problems: [{ title, url?, catalogProblemId? }] }` | same as `GET /commit45` |
| `PATCH /commit45/problems/:id` | `{ solved, solvedOn? }` | same as `GET /commit45` |
| `GET /dashboard/today` | `?tz=` | `{ data: { solved, newProblems, reattempts } }` |
| `PATCH /problems/:id/attempts/:attemptId` | `{ timeTakenMins?, confidence?, solvedAlone?, notes? }` | `{ attempt }` |

`syncedReviews` (`ALL`, `MEDIUM_HARD` by default, or `NONE`) decides which solves from LeetCode, solution repos, Commit45 and lists get reviews; an unknown difficulty counts as medium. Manual logs use `needsRevision`. `dailyReviewLimit` (1-50, default 5) is how many reviews the home screen and reminders ask for each day, counting those already finished that day; `/revisions/due` still returns them all. A problem without reviews counts as solved everywhere.

List statuses: `not_started`; `needs_revision` (a review is due, or confidence is 1-2); `mastered` (the last review graduated); otherwise `solved`.

**NeetCode 150 source.** `src/data/neetcode-150.json` was taken from the problem data neetcode.io ships to every visitor and checked against LeetCode's API on 2 Jan 2027. NeetCode now files *Generate Parentheses* under Backtracking, so Stack has 6 problems and Backtracking 10.

### Goals

- `POST /goals` `{ topicId, targetCount }` → `{ goal }` (creates or updates the goal for that topic)
- `GET /goals` → `{ goals: [{ id, topicId, targetCount, topic: { id, name }, solvedCount, progressPct }] }`
- `DELETE /goals/:id` → `{ message }`

### Dashboard

**`GET /dashboard/progress?tz=Asia/Kolkata`**

```json
{
  "status": "success",
  "data": {
    "topics": [
      { "topicId": "...", "topicName": "Array", "solvedCount": 12, "targetCount": 20,
        "avgConfidence": 3.8, "goalProgressPct": 60 }
    ],
    "difficultyStats": { "easy": 8, "medium": 10, "hard": 2, "total": 20 },
    "timeZone": "Asia/Kolkata",
    "streak": { "current": 4, "longest": 9, "lastSolvedDate": "2026-11-10" },
    "heatmap": [{ "date": "2025-11-11", "count": 0 }, "... 365 days, oldest first ..."],
    "avgTimeByDifficulty": { "easy": 14.5, "medium": 31, "hard": 52, "overall": 27.2 },
    "solvedAlonePct": 70,
    "avgConfidence": 3.6,
    "goalProgress": { "goalsSet": 3, "goalsMet": 1, "overallPct": 64.3 },
    "revisionsDue": 2
  }
}
```

The current streak stays alive until the end of today (a streak through yesterday still counts). `goalProgress.overallPct` caps each goal at 100%.

**`GET /dashboard/patterns`** → `{ data: { patterns: [{ patternId, patternName, solvedCount, topics: [{ topicId, topicName }], avgConfidence, solvedAlonePct }] } }`

Both endpoints keep their original fields; everything else was added on top.

### AI (optional, not used by the app)

The server works without any of this. The provider is chosen by `AI_PROVIDER`. Every response includes `source: "rules" | "ollama" | "anthropic"`, the provider that actually answered. If the configured provider fails, times out or returns nothing usable, the request is answered by `rules` and the response also carries `fallbackFrom` and `fallbackReason` (e.g. `AI_UNAVAILABLE`, `AI_TIMEOUT`). The generation endpoints are rate-limited per user (`AI_RATE_LIMIT_MAX`); `/ai/status` isn't.

| Method & path | Body | Response |
|---|---|---|
| `GET /ai/status` | — | `{ provider, model, reachable, detail, fallback: "rules" }` |
| `POST /ai/recommend` | `{ problemId }` | `{ recommendations: [{ number, title, difficulty, reason }], overallReason, filteredOut, source }` |
| `POST /ai/weakness-analysis` | — | `{ strengths: [string], weakAreas: [string], recommendation, source }` |
| `POST /ai/study-plan` | `{ minutesAvailable: 5-720 }` | `{ tasks: [{ type: "REVISION" \| "PRACTICE" \| "BREAK", description, estMinutes }], totalMinutes, source }` |

Providers:

- **rules** (app label "Smart rules"): deterministic, no model.
  - **Weak areas** come from low average confidence, a low share solved without hints, slow time against a difficulty benchmark (15/30/45 min), goal gaps, and untouched topics or patterns.
  - **Study plans** put overdue revisions first, then real practice problems for the weakest patterns, fitted to the time you have.
  - **Recommendations** come from `src/data/leetcode-problems.json`, a curated list of 167 real LeetCode problems covering every seeded pattern. Problems you've already solved are excluded. The same pattern at the next difficulty comes first, or the same difficulty if your confidence was 2 or lower.
- **ollama** ("Local AI"): calls `/api/chat` with a JSON schema in `format` and validates the answer with zod. There's no web search, so the model picks recommendations from a shortlist of curated candidates: the schema limits `number` to that shortlist, the server checks it again, and titles and difficulties come from the dataset.
- **anthropic** ("Claude"): `ANTHROPIC_MODEL` with web search for recommendations and `ANTHROPIC_FAST_MODEL` for the other two. Output is constrained by structured outputs.

Problems you've already logged are always filtered out on the server (`filteredOut`), and study plans never exceed `minutesAvailable`.

---

## Releasing the app

Pushing a version tag builds, signs and publishes an APK (`.github/workflows/release-apk.yml`):

```bash
git tag v1.0.1 && git push origin v1.0.1
```

Every release is signed with the same key, held only in the repository's Actions secrets, so new APKs install over old ones. GitHub can't show a secret again: if the secrets are deleted, updates need a new key and a reinstall.

---

## Data model notes

- Topics and patterns are seeded by `prisma/seed.ts`, which only upserts and never deletes, so it can't wipe users' tags or goals. Renaming an entry there adds a new row; rename existing rows with a migration.
- Migrations live in `prisma/migrations`. `20261110…_revision_rating_and_indexes` adds `Revision.rating`, `Revision.createdAt` and lookup indexes. It's additive, so it's safe on existing data. `20261110112237_problem_attempts` adds the `ProblemAttempt` table (also additive).
- `20270102000000_all_in_one_tracker` adds the lists, sync, solution repo and Commit45 tables, and lets solve details be empty. It keeps all existing rows.
- `20270102120000_review_settings` adds the two review settings to `User`. Existing reviews are not touched.
