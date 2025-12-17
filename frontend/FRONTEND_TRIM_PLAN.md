# Frontend Trim Plan – Hypertube

This document outlines which frontend features are **required** for the subject and current UX, and which parts are **good candidates for removal or refactor** to reduce the code footprint without breaking used behavior.

The earlier backend rule still applies:  
**If a feature is actively used in the UI, it stays, unless we explicitly decide to remove or redesign that UI.**

---

## 1. High‑level structure & biggest files

Top‑level Vue files by size (approximate, from `wc -l`):

- `src/components/MoviePlayer.vue` – ~665 lines
- `src/views/ActivityView.vue` – ~544 lines
- `src/views/LibraryView.vue` – ~319 lines
- `src/views/MovieView.vue` – ~313 lines
- `src/views/ProfileView.vue` – ~191 lines
- `src/layouts/MainLayout.vue` – ~129 lines
- `src/components/UserStatsPanel.vue` – ~128 lines

These are the main focus areas for any trim/refactor work on the frontend.

---

## 2. Routing & required views

`src/router/index.ts` defines the following routes:

- Public / guest routes:
  - `/` (`HomeView`) – top movies and quick links.
  - `/login` (`LoginView`).
  - `/register` (`RegisterView`).
  - `/forgot-password` (`ForgotPasswordView`).
  - `/reset-password` (`ResetPasswordView`).
  - `/oauth/callback` (`OAuthCallbackView`).
  - `/activity` (`ActivityView`) – community activity.

- Authenticated routes:
  - `/library` (`LibraryView`) – main catalog.
  - `/movies/:id` (`MovieView`) – movie detail + player.
  - `/profile` (`ProfileView`) – current user profile + stats.
  - `/users/:id` (`UserProfileView`) – other user’s profile.

The subject requires: registration/login, password reset, library, movie detail, profile views, and a front page with top movies. The route set is consistent with those requirements plus an extra **community activity** page and profile stats.

---

## 3. What is clearly required vs optional

### 3.1 Required for subject compliance & current UX

- Authentication flow:
  - `LoginView`, `RegisterView`, `ForgotPasswordView`, `ResetPasswordView`, `OAuthCallbackView`.
  - `useAuth` composable and navigation guards in `router/index.ts`.

- Pages:
  - `HomeView` – front page with top movies (used, and mentioned in the subject).
  - `LibraryView` – search, filters, infinite scrolling; primary catalog UX.
  - `MovieView` – movie details, comments, and embeds `MoviePlayer`.
  - `ProfileView`, `UserProfileView` – profile management and viewing.

- Core components:
  - `MoviePlayer.vue` – streaming, subtitles, resume, torrent selection.
  - `MainLayout.vue` – app shell, app bar, nav, language, theme.
  - `LanguageSwitcher.vue`, `ThemeToggle.vue`, basic `useApi`, `useAuth` composables.
  - Comments UI on `MovieView` (ties to backend `/movies/:id/comments` and `/comments`).

These should not be removed; only targeted refactors are reasonable here.

### 3.2 Optional / “bonus” UI (above the spec)

From the subject’s perspective (and based on earlier backend mapping):

- Community activity page:
  - `ActivityView.vue` and route `/activity`.
  - Uses backend `GET /comments` and `GET /activity/favorites`.
  - This is a social/bonus feature, not mandated by the spec.

- Profile stats:
  - `UserStatsPanel.vue` (used in `ProfileView`).
  - Backend stats endpoints (`/users/me/stats`, `/users/:id/stats`).  
  - Also a UX bonus and not required by the subject.

Both are currently used in the UI. We should keep them **unless** you explicitly decide to drop these features to save code.

---

## 4. Refactor / trim opportunities (without removing features yet)

The focus here is on restructuring large files and simplifying logic while keeping behavior and visible features the same.

### 4.1 `MoviePlayer.vue` (~665 lines)

**Responsibilities currently mixed together:**

- Token handling and stream URL building.
- Torrent selection and activity lifecycle (`/torrent-activity`, `/stream/check`).
- HLS player wiring (`Hls.js` vs native), resume logic, subtitle application.
- Progress reporting (`/movies/:id/status`), watched marking.
- Subtitles UI and selection.

**Refactor suggestions:**

- Extract composables/helpers into `src/composables`:
  - `useMovieStreaming(movieId, movie, request, authToken)`:
    - Handles torrent selection, `streamUrl`, `streamCheck`, torrent activity start/stop, resume, and error state.
  - `useSubtitles(movieId, request, authToken)`:
    - Handles subtitle track fetching, `selectedSubtitleId`, `activeSubtitleTrack`, `applySelectedSubtitle`, `ensureDefaultSubtitleSelected`.
  - `useProgressReporting(movieId, request)`:
    - Handles `markWatched`, `onProgress`, `computeInitialResumeSeconds`.

- Then `MoviePlayer.vue` template stays the same, but `<script setup>` becomes a thin wiring layer that calls these composables.

This would shrink `MoviePlayer.vue` significantly (likely under 400–450 lines) and move reusable logic into small, focused composables without affecting behavior.

### 4.2 `ActivityView.vue` (~544 lines)

**Responsibilities currently mixed:**

- Layout logic for desktop vs mobile (paired rows vs stacked lists).

- Data fetching for comments and favorites, pagination, error handling.
- Community cell rendering (comments and favorites cards) with repeated markup.

**Refactor suggestions:**

- Extract data logic:
  - `useCommunityActivity(request)` composable:
    - Returns `comments`, `favorites`, loading flags, `commentsHasMore`, `favoritesHasMore`, `loadMore`, `error`, etc.
  - `pairedRows` computation can also live in this composable or a separate helper.

- Extract repeated card structures into small components:
  - `ActivityCommentCard.vue` – renders a single comment card (used in both desktop and mobile sections).
  - `ActivityFavoriteCard.vue` – renders a single favorite card.

- Keep `ActivityView.vue` focused on the layout (two sections + mobile/desktop switching), greatly reducing its size.

This keeps the community activity feature entirely intact but makes the file smaller and more maintainable.

### 4.3 `LibraryView.vue` (~319 lines)

**Responsibilities:**

- Filter bar UI (provider toggle, search, sort, sliders, genre chips, favorites checkbox).
- Movie grid and infinite scroll behavior.

**Refactor suggestions:**

- Extract filter logic into a composable:
  - `useLibraryFilters()`:
    - Holds `provider`, `search`, `sortBy`, `sortOrder`, `minRating`, `yearRange`, `genre`, `favoritesOnly`.
    - Exposes `resetFilters()`, `buildQueryParams()`.

- Extract data fetching into `useLibraryMovies(request, filters)`:
  - Handles `movies`, `loading`, `loadError`, pagination/infinite scroll, and `reload()`.

`LibraryView.vue` would then mostly be markup and layout, with simpler script logic.

### 4.4 Smaller components

- `MainLayout.vue` (~129 lines):
  - Already reasonably small; recent changes around mobile app bar made it more complex, but at this size a split is optional.

- `UserStatsPanel.vue` (~128 lines):
  - Focused on stats display; splitting isn’t necessary unless you later drop stats or add significantly more functionality.

---

## 5. Actual removal candidates (if you decide to drop features later)

Only if you want **real code footprint reduction**, not just refactors:

- **Community activity (optional):**
  - Remove:
    - `ActivityView.vue`, relevant i18n strings, and the `/activity` route and menu items.
  - Backend impact:
    - Could then remove `ActivityModule` and possibly trim `/comments` usage to just movie detail.

- **Profile stats (optional):**
  - Remove `UserStatsPanel.vue` and any stats section in `ProfileView`.
  - Backend impact: could drop `/users/me/stats` and `/users/:id/stats` and related `UserStatsService` logic.

These are **bonus features** from the subject’s perspective, but they are part of your current UX; removal would simplify both frontend and backend, at the cost of losing those pages/widgets.

---

## 6. Next Steps

If you want to proceed with frontend refactors without dropping features, the safest order is:

1. Refactor `MoviePlayer.vue` using composables (`useMovieStreaming`, `useSubtitles`, `useProgressReporting`).
2. Refactor `ActivityView.vue` by extracting `useCommunityActivity` and card components.
3. Refactor `LibraryView.vue` into filter/data composables.

If, later, you decide to actually shrink features (e.g., remove community activity or stats), we can update this plan and then remove both the frontend components and matching backend endpoints in a coordinated way.

