# Backend Trim Plan – Hypertube

This document lists which backend features are **required** versus **optional refactor/trim candidates**, under the following constraints:

- **Anything currently used by the frontend stays.**
- **All auth providers stay** (42, Google, GitHub).
- **Sliding token refresh (`POST /auth/refresh`) stays.**
- **User stats stay.**
- **HLS streaming (manifest + segment endpoints) and `streamCheck` stay.**

Only code that is both (a) outside the subject requirements and (b) not used by the current frontend should be considered for removal.

---

## 1. Required Backend Responsibilities (Summary)

From the subject + existing frontend, the backend must provide at least:

- Auth & accounts: register, local login, OAuth login (42 + ≥1 extra), password reset via email, logout, token refresh, OAuth2 `/oauth/token`.
- Profiles & users: public list, detailed profile, profile update, avatar upload, profile stats (kept), preferred language.
- Library & movies: `/movies`, `/movies/:id`, multi‑source catalog (≥2 external providers), search, sort, filters, watched/unwatched & favorites, infinite scroll.
- Streaming & torrents: HLS manifest + segments from torrents, mkv support via on‑the‑fly conversion, torrent lifecycle, 1‑month cleanup, readiness check (`/stream/check`).
- Subtitles: listing + serving from IA/OpenSubtitles for English and preferred language when available.
- Comments: required REST routes (`/comments`, `/movies/:id/comments` and variants).
- Activity: community activity (latest comments and favorites), as used by the frontend.
- REST/OAuth2 API semantics and security (no plaintext passwords, no SQL injection, no unsafe uploads, etc.).

---

## 2. Module Overview (What Stays vs What Can Be Touched)

### 2.1 AuthModule (`backend/src/auth`)

**What stays (required or used)**

- `AuthController`:
  - `POST v1/auth/register`
  - `POST v1/auth/login`
  - `POST v1/auth/local`
  - `POST v1/auth/logout`
  - `POST v1/auth/refresh` (sliding token)
  - `POST v1/auth/forgot-password`
  - `POST v1/auth/reset-password`
  - `POST v1/oauth/token`
  - `GET v1/auth/42` + callback
  - `GET v1/auth/google` + callback
  - `GET v1/auth/github` + callback

- `AuthService`:
  - Registration, login, OAuth2 token, password reset, and OAuth user creation.

These endpoints are either mandated by the subject (OAuth2, password reset, multiple providers) or explicitly used by the frontend. **No removal is planned here.**

**Refactor‑only opportunities**

- Keep behavior but you may:
  - Reduce console noise in error paths (e.g. `console.error('Registration failed:', err)`).
  - Extract email template into a helper to shrink `auth.service.ts` without changing behavior.

---

### 2.2 UsersModule (`backend/src/users`)

**What stays**

- `GET v1/users` – id + username (required by spec).
- `GET v1/users/:id` – id, username, email, profile picture URL (required by spec).
- `GET v1/users/:id/public` – public profile (email hidden).
- `GET v1/users/me` – current user profile.
- `GET v1/users/me/stats`, `GET v1/users/:id/stats` – **user stats (explicitly kept)**.
- `PATCH v1/users/:id` – update own user data (username, email, password, preferredLanguage, etc.).
- `POST v1/users/me/avatar` – avatar upload (with validation and limits).

These are either required by the subject or used by the frontend (profile pages, stats widgets, avatar uploads). **No removals here.**

**Refactor‑only opportunities**

- Possibly move avatar upload directory configuration fully into config (already mostly done).

---

### 2.3 MoviesModule (`backend/src/movies`)

**What stays**

- `MoviesController`:
  - `GET v1/movies` – catalog listing with search, sort, filters.
  - `GET v1/movies/:id` – detailed movie info.
  - Streaming (HLS):
    - `GET v1/movies/:id/stream.m3u8` – HLS manifest.
    - `GET v1/movies/:id/stream/:segment` – HLS segments.
  - Readiness:
    - `GET v1/movies/:id/stream/check` – **kept**, used by the frontend to avoid early stream errors.
  - Subtitles:
    - `GET v1/movies/:id/subtitles` – list tracks.
  - Torrent activity:
    - `POST v1/movies/:id/torrent-activity`
    - `DELETE v1/movies/:id/torrent-activity/:hash`

- `MoviesService`:
  - `findAll`, `findOne` – integration of catalog, torrents, and user status.
  - HLS streaming helpers (`streamHls`, `streamHlsSegment`).
  - `streamCheck`, `listSubtitles`, `activateTorrentActivity`, `deactivateTorrentActivity`.

All of these are essential for the current movie player and library UX.

**Candidate for removal (legacy / unused)**

- `GET v1/movies/:id/stream` and `MoviesService.stream` (non‑HLS, range‑based):
  - The current frontend builds URLs with `.m3u8` and uses HLS (`Hls.js`). It does **not** call the plain `/movies/:id/stream` endpoint.
  - If we confirm via frontend code search that `/stream` is unused, we can:
    - Remove the controller method for `GET :id/stream`.
    - Remove `MoviesService.stream` and any range‑specific logic in `StreamingService` that’s only used by this path.
  - This keeps segment‑based streaming (required) while trimming a legacy path.

**Refactor‑only opportunities**

- Consolidate shared logic between `streamCheck`, `streamHls`, and `streamHlsSegment` that:
  - Resolves the movie.
  - Looks up/activates a torrent hash.
  - Logs status.
  - This reduces duplication without changing behavior.

---

### 2.4 MoviesCatalog & Torrents (`movies-catalog.service.ts`, `movie-torrents.service.ts`)

**What stays**

- Two+ external sources for the catalog (TMDb + Internet Archive) with search, popular, and filters that the frontend uses (sort by title, rating, year; genre; min rating; etc.).
- Torrent discovery via:
  - Internet Archive (via `archive.provider.ts` / `fetchArchiveFiles`, `searchArchiveDocs`, etc.).
  - `torrent-search-api` providers (`Vodo`, `PublicDomainTorrents`, `ArchiveOrg`, `legittorrents`).

**Refactor‑only opportunities**

All changes here must respect the existing filters used by `frontend/src/views/LibraryView.vue`. Within that constraint:

- Simplify environment toggles (`ENABLE_TMDB`, `ENABLE_TORRENTSEARCH`) if you always deploy with a single configuration (e.g. always enabling both) to reduce branching.
- Reduce provider list if certain `torrent-search-api` providers are flaky or unused (keeping at least one additional legal source alongside IA to satisfy “two sources”).
- Factor out duplicate filtering/sorting logic; keep behavior identical.

Because the library view is quite feature‑rich, **do not remove any filters or sort options that the frontend currently exposes** without updating the UI.

---

### 2.5 CommentsModule (`backend/src/comments`)

**What stays**

- `GET v1/comments` – latest comments (with `limit`/`page`).
- `GET v1/comments/:id` – single comment.
- `GET v1/movies/:movieId/comments` – comments for a movie.
- `POST v1/movies/:movieId/comments` – create comment bound to movie id (used by frontend).
- `PATCH v1/comments/:id` – update (auth only).
- `DELETE v1/comments/:id` – delete (auth only).

These align with the subject’s API requirements and are used by the frontend (home activity via `GET /comments` and movie detail comments via `GET/POST /movies/:id/comments`). The standalone `POST /comments` endpoint is not used by the frontend and can be removed.

---

### 2.6 UserStatusModule (`backend/src/user-status`)

**What stays**

- `GET v1/movies/:movieId/status`
- `PATCH v1/movies/:movieId/status`

This module backs:

- Watched vs unwatched thumbnails.
- Resume progress.
- Favorites flag.
- Last‑watched timestamps (used by cleanup and activity).

All of these are currently used and also support subject requirements (watched/unwatched distinction, cleanup after 1 month). **No removal or simplification planned here.**

---

### 2.7 ActivityModule (`backend/src/activity`)

**What stays**

- `GET v1/activity/favorites` – latest favorites activity, used by the community activity view on the frontend.

Because the frontend actively uses this endpoint and the community activity UI is an important part of the UX, **ActivityModule stays as‑is**.

Refactors here would be cosmetic (e.g., adjusting DTOs/types), not behavioral.

---

### 2.8 SubtitlesModule (`backend/src/subtitles`)

**What stays**

- `GET v1/subtitles/:trackId` – serves `.vtt` subtitle files, fetching and caching them from Internet Archive or OpenSubtitles.

Required to fulfill the subtitle requirements; **no removal**. Only very minor refactors (e.g., improving error log wording) would be considered.

---

### 2.9 TorrentModule & StreamingModule (`backend/src/torrent`, `backend/src/streaming`)

**What stays**

- Torrent lifecycle management (start/stop per user/movie).
- HLS streaming helpers to support:
  - `GET /movies/:id/stream.m3u8`
  - `GET /movies/:id/stream/:segment`

These are core to the player and must remain. The plain range‑based streaming endpoint (`GET /movies/:id/stream`) appears unused by the current frontend (which only builds `.m3u8` URLs), but per project constraints the streaming module and its endpoints are left unchanged.

---

### 2.10 CleanupModule (`backend/src/cleanup`)

**What stays**

- `CleanupService` cron job that:
  - Scans the movie storage directory.
  - Uses `UserMovieStatus` to check if a movie has been watched in the last 30 days.
  - Deletes stale movie files that are older than 30 days and unwatched in that period.

This is the implementation of the subject’s “unwatched for a month -> erase” rule, so it **must stay**.

Only minor refactors (e.g., making the cron expression configurable) would be considered.

---

### 2.11 AppModule & Health (`backend/src/app.module.ts`, `app.controller.ts`)

**What stays**

- `GET v1/health` – health check endpoint.

This is optional from the subject’s perspective but very small and helpful in practice. We keep it.

---

## 3. Concrete Trim / Refactor Candidates (Safe Under Current Constraints)

Given the “frontend‑used features stay” rule and the explicit requirements you listed, the realistic trim/refactor opportunities are:

1. **Trim redundant comment creation route**  
   - The frontend only uses `POST /movies/:id/comments` for creating comments; `POST /comments` is unused and can be removed along with its DTO wiring.

2. **Simplify configuration branching in catalog/torrents (behavior‑preserving)**  
   - Reduce `ENABLE_TMDB` / `ENABLE_TORRENTSEARCH` logic if you always deploy with a fixed combination, by:
     - Collapsing equivalent branches.
     - Hard‑coding provider sets where appropriate.
   - Do **not** change query semantics (filters/sorts) used by `LibraryView` without updating the frontend.

3. **Deduplicate streaming/torrent activation helpers**  
   - Introduce an internal helper in `MoviesService` to handle “resolve movie + find/activate torrent hash” logic, used by `streamCheck`, `streamHls`, and `streamHlsSegment`.
   - This reduces code size and improves maintainability without changing any external behavior.

4. **Minor cleanup: logging & error messaging**  
   - Reduce verbose `logger.debug` lines where they do not aid debugging, especially in hot paths like `MovieTorrentsService.enrich` and streaming.
   - Keep logs that are genuinely helpful for production debugging, but trim long concatenated strings where possible.

---

## 4. Next Steps

If you confirm that `/movies/:id/stream` and one of the comment creation routes are truly unused by the frontend (and any external consumers), we can:

- Implement comment route removals in a focused set of patches:
  - Delete the unused `POST /comments` endpoint and its DTO wiring.
  - Clean up imports and DI wiring.
- Apply the internal refactors (shared helpers, log cleanup) to further reduce the footprint without altering behavior.

Everything else in this plan assumes **all currently used features (auth providers, sliding token, stats, activity, HLS segments, `streamCheck`) remain intact**, and that the streaming module (including `/movies/:id/stream`) is not modified.
