# Yeetster

A Hitster-style music party game for any Spotify playlist. Teams hear a mystery song, drag it into
their timeline, lock it in, and find out if they were right. Release years are looked up by Claude
(with a web search double check for tricky songs) and saved in a CSV, so each song is only looked up once.

Design docs: [docs/technical-documentation.md](docs/technical-documentation.md) and
[docs/business-logic.md](docs/business-logic.md).

## Requirements

- **Node.js 22 or newer**
- **Spotify Premium** (needed to play music in the browser)
- **A Claude API key** (pay as you go, a few dollars goes a long way)
- **Desktop Chrome, Edge or Firefox**

## Setup

### 1. Install Node.js

Download the **LTS** installer from [nodejs.org](https://nodejs.org) and run it with the default options.
Then open a **new** terminal and check:

```bash
node -v    # should print v22 or higher
```

### 2. Get the code

```bash
git clone https://github.com/Kristofvagymi/yeetster.git
cd yeetster
npm install
```

No git? On GitHub click **Code → Download ZIP**, unzip it, open a terminal in that folder and run `npm install`.

### 3. Create a Spotify app

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and click **Create app**.
2. Any name and description is fine. Set the **Redirect URI** to exactly
   `http://127.0.0.1:8888/api/auth/callback` (`localhost` won't work).
3. Tick **Web API** and **Web Playback SDK**, then save.
4. Open the app's **Settings** and copy the **Client ID** and **Client secret**.
5. Under **User Management**, add the Spotify account you'll play with.

### 4. Get a Claude API key

1. Sign up at the [Claude Console](https://platform.claude.com). This is separate from a Claude.ai subscription.
2. Add a few dollars of credit under **Billing**. The app shows what it costs while it prepares songs.
3. Open [API keys](https://platform.claude.com/keys/api-keys), click **Create key** and copy it. It's only shown once.

### 5. Fill in `.env`

Copy `.env.example` to a new file called `.env` (`cp .env.example .env`) and paste in your three values:

```ini
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
ANTHROPIC_API_KEY=sk-ant-...
```

### 6. Play

```bash
npm run dev
```

Open **http://127.0.0.1:5173** (not `localhost`), connect Spotify, paste a playlist link, let it prepare
the songs, add teams, play. Once a few playlists are in your song library, **Yeetbox** on the same screen
shuffles them all together, no playlist needed.

Prefer a single port? Run `npm run build`, then `npm start`, and open http://127.0.0.1:8888.

## Environment variables

Only the three above are required. Everything else has sensible defaults.

<details>
<summary>All variables</summary>

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | yes | - | Spotify app credentials |
| `ANTHROPIC_API_KEY` | yes | - | Claude API key |
| `SPOTIFY_REDIRECT_URI` | no | `http://127.0.0.1:8888/api/auth/callback` | Must match the dashboard exactly |
| `PORT` | no | `8888` | Server port |
| `WEB_ORIGIN` | no | `http://127.0.0.1:5173` | Where the browser is sent after login |
| `DATA_DIR` | no | `./data` | Location of `songs.csv` and the Spotify token file |
| `CLAUDE_MODEL_PASS1` / `CLAUDE_MODEL_PASS2` | no | `claude-sonnet-5` | Model for the year lookup / the web-search check (`claude-opus-5` for maximum recall) |
| `CLAUDE_EFFORT_PASS1` / `CLAUDE_EFFORT_PASS2` | no | `low` / `medium` | Thinking effort per pass |
| `WEB_SEARCH_MAX_USES` | no | `2` | Searches allowed per checked song - the main cost driver |
| `ENRICH_BATCH_SIZE` | no | `20` | Songs per Claude call |
| `ENRICH_PASS1_CONCURRENCY` / `ENRICH_PASS2_CONCURRENCY` | no | `3` / `2` | Parallel Claude calls |
| `MIN_TRACK_DURATION_MS` | no | `45000` | Shorter tracks are skipped |

</details>

## Data

- `data/songs.csv` - your song library (years, start positions, sources). Edit it in the app under
  "Song library", or in a spreadsheet while the server is stopped.
- `data/spotify-token.json` - your Spotify login (git-ignored). Delete it to log in again.

## Scripts

```bash
npm run dev          # run the app (both parts, auto-reload)
npm test             # unit tests
npm run typecheck    # type check
npm run build        # production build (served by `npm start`)
```

## Notes and limitations

- Spotify's own playlists (Today's Top Hits, This Is ..., Daily Mix) can't be read by apps like this.
  Copy the songs into a playlist of your own first.
- Where a song starts playing is Claude's best guess, not a perfect chorus detector. Replay as often as
  you like, and fix the start in the song library.
- Refreshing the page ends the current game. Your song library and Spotify login are kept.
