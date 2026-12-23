# Yeetster

A Hitster-style music timeline party game for any Spotify playlist. Teams listen to a mystery song,
drag it into their timeline, lock it in, and find out whether they were right. Release years come
from Claude (with a web-search double check for uncertain songs) and are cached in a CSV so each
song is only looked up once.

Design docs: [docs/technical-documentation.md](docs/technical-documentation.md) and
[docs/business-logic.md](docs/business-logic.md).

## Requirements

- Node 22+ (tested on 24)
- A Spotify **Premium** account and a Spotify app in [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) with
  - Redirect URI `http://127.0.0.1:8888/api/auth/callback` (must be `127.0.0.1`, Spotify rejects `localhost`)
  - "Web API" and "Web Playback SDK" enabled
  - your Spotify user added to the app's user list (Development Mode)
- An Anthropic API key
- Desktop Chrome, Edge or Firefox (the Spotify Web Playback SDK needs Widevine DRM)

## Setup

```bash
cp .env.example .env     # then fill in the values
npm install
npm run dev              # server on http://127.0.0.1:8888, web app on http://127.0.0.1:5173
```

Open **http://127.0.0.1:5173** (not `localhost`), connect Spotify, paste a playlist link, prepare the songs, add teams, play. Once a few playlists are in the song library, **Yeetbox** on the same screen shuffles all of them together - no playlist needed.

Production-style single port: `npm run build` then `npm start` and open http://127.0.0.1:8888.

## Environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | yes | - | Spotify app credentials |
| `SPOTIFY_REDIRECT_URI` | no | `http://127.0.0.1:8888/api/auth/callback` | Must match the dashboard exactly |
| `ANTHROPIC_API_KEY` | yes | - | Claude API key |
| `PORT` | no | `8888` | Server port |
| `WEB_ORIGIN` | no | `http://127.0.0.1:5173` | Where the browser is sent after login |
| `DATA_DIR` | no | `./data` | Location of `songs.csv` and the Spotify token file |
| `CLAUDE_MODEL_PASS1` / `CLAUDE_MODEL_PASS2` | no | `claude-sonnet-5` | Model for the year lookup / the web-search verification (`claude-opus-5` for maximum recall) |
| `CLAUDE_EFFORT_PASS1` / `CLAUDE_EFFORT_PASS2` | no | `low` / `medium` | Thinking effort per pass |
| `WEB_SEARCH_MAX_USES` | no | `2` | Searches allowed per verified track - the main cost driver |
| `ENRICH_BATCH_SIZE` | no | `20` | Tracks per Claude call |
| `ENRICH_PASS1_CONCURRENCY` / `ENRICH_PASS2_CONCURRENCY` | no | `3` / `2` | Parallel Claude calls |
| `MIN_TRACK_DURATION_MS` | no | `45000` | Shorter tracks are skipped |

## Data

- `data/songs.csv` - the song library (years, start positions, sources). Safe to edit in a spreadsheet while the server is stopped; also editable in the app under "Song library".
- `data/spotify-token.json` - the Spotify refresh token (git-ignored). Delete it to force a new login.

## Scripts

```bash
npm run dev          # both apps in watch mode
npm test             # server + web unit tests (vitest)
npm run typecheck    # tsc for both apps
npm run build        # production build of the web app (served by `npm start`)
```

## Notes and limitations

- Spotify-owned editorial playlists (Today's Top Hits, This Is ..., Daily Mix) cannot be read by development-mode apps. Copy their tracks into a playlist of your own.
- The "signature start" position is Claude's estimate with a heuristic fallback, not a beat-accurate chorus detector. Replay is unlimited and the start can be corrected in the song library.
- Games are not persisted; a page refresh ends the current game. The song library and login survive restarts.
