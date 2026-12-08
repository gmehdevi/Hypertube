# Hypertube

A film streaming application built with Vue, NestJS and PostgreSQL. It connects catalogue browsing and torrent selection to progressive downloads, FFmpeg conversion and HLS playback in the browser.

The project also includes profiles, search filters, subtitles, comments, favourites and playback history. It was developed as a 42 project.

## My role

Led development, including the streaming pipeline and the integration of qBittorrent and FFmpeg.

![Hypertube streaming flow schematic](docs/images/overview.svg)

*Illustrative placeholder showing the streaming flow.*

## How playback works

1. The frontend searches the catalogue and displays available film information and sources.
2. The backend selects a torrent and coordinates its download through qBittorrent.
3. The streaming service checks file availability and starts FFmpeg conversion as data becomes available.
4. The browser requests an HLS playlist and its video segments. The backend manages conversion sessions and serves the generated files.

The streaming service also supports direct HTTP streaming with range requests. Download readiness, stalled transfers and subtitle retrieval are handled separately from the browser player.

## Main components

| Component | Role |
| --- | --- |
| `frontend/` | Vue 3, Vuetify and Vite interface; `hls.js` playback |
| `backend/src/movies/` | Catalogue providers, film metadata and torrent selection |
| `backend/src/torrent/` | qBittorrent integration and download sessions |
| `backend/src/streaming/` | FFmpeg processes, HLS playlists and segment delivery |
| `backend/src/subtitles/` | Subtitle discovery and retrieval |
| PostgreSQL / TypeORM | Accounts, film records and user activity |

## Run the development stack

Requirements: Docker with Compose, Bash, network access for package installation and the configured providers, and storage for downloaded media and generated HLS segments. The development containers use Node 18 and PostgreSQL 15; FFmpeg is installed in the backend container.

Create a root `.env` before starting. The configuration keys are defined in [`backend/src/config/validation.ts`](backend/src/config/validation.ts). Set a local `JWT_SECRET`, qBittorrent credentials, and the settings for the integrations you intend to use.

| Settings | Purpose |
| --- | --- |
| `POSTGRES_*` | Database connection; keep these consistent with the Compose services |
| `QBITTORRENT_*`, `MOVIES_PATH` | Download service and shared media storage |
| `VITE_API_BASE_URL`, `APP_ORIGIN` | Frontend API routing and allowed origins |
| `TMDB_ACCESS_TOKEN`, `OMDB_API_KEY`, `OPEN_SUBTITLES_API_KEY` | Enabled catalogue and subtitle integrations |
| `MAIL_*`, provider OAuth settings | Account email and external sign-in |

For the development proxy, `VITE_API_BASE_URL=/v1` uses the backend service configured in `docker-compose.dev.yml`. Use your own credentials; the current Compose file also contains database defaults that should be reviewed.

From the repository root:

```bash
bash manage.sh dev
```

| Service | Local address |
| --- | --- |
| Frontend | `http://localhost:5173` |
| Backend API | `http://localhost:3000/v1` |
| qBittorrent Web UI | `http://localhost:8080` |

`bash manage.sh logs backend-dev` follows backend logs. `bash manage.sh down` stops the stack while retaining its named volumes.

## Development and checks

The frontend provides `npm run build` and `npm run lint`; the backend provides `npm run build`. Run these in their respective directories or running development containers.

[`backend/scripts/test-torrents.js`](backend/scripts/test-torrents.js) and [`backend/scripts/test-subtitles.js`](backend/scripts/test-subtitles.js) are live integration probes, dependent on provider availability and configuration. They are not a complete automated test suite.

## Current setup notes

- The production Compose file maps both the frontend and qBittorrent to host port `8080`; assign distinct host ports before starting that configuration.
- The frontend production Dockerfile references `frontend/.env.example`, which is absent from the repository. Supply the intended template or update that copy step before building.
- `manage.sh clean` removes Docker containers and volumes beyond this project. Use `manage.sh down` for normal shutdown.
- Provider availability, downloaded-file completeness and FFmpeg processing affect playback readiness.

