# Yeetster - Technical Documentation

Yeetster is a locally hosted, Hitster-style music timeline game built on Spotify playlists.
This document describes the architecture, integrations, data model and implementation
approach. Game rules and product behaviour are in [business-logic.md](business-logic.md).

Status: design document (pre-implementation). Everything here is a proposal to build against;
the "Decisions" and "Assumptions" sections list what was agreed and what was assumed.

---

## 1. Feasibility verdict

**Implementable.** Every required capability has a supported path:

| Need | How | Caveat |
|---|---|---|
| Log in with a Spotify Premium account | Spotify Authorization Code flow (server-side, client secret stays on the server) | Redirect URI must be a loopback IP (`http://127.0.0.1:<port>/...`), not `localhost` (Spotify requirement since April 2025) |
| Read a public playlist by URL | Spotify Web API `GET /playlists/{id}` + paginated `GET /playlists/{id}/items` (the older `/tracks` path now returns 403) | Spotify-owned editorial/algorithmic playlists (e.g. "Today's Top Hits") return 404 for development-mode apps since Nov 2024. User-created public playlists work |
| Play a track from an arbitrary position | Spotify **Web Playback SDK** (in-browser player, Premium only) + `PUT /me/player/play` with `position_ms` | 30-second `preview_url`s are `null` for apps created after Nov 2024, so the SDK is the only option. Needs a DRM-capable desktop browser (Chrome/Edge/Firefox) |
| Determine the release year | Claude API, structured output, batched; web search second pass for low-confidence tracks | Spotify's `album.release_date` is often a remaster/compilation date - that is exactly why Claude is used |
| "Signature start" position | Claude's best estimate + heuristic fallback | Spotify Audio Analysis (song sections) is no longer available to dev-mode apps. Claude's timestamps are approximate; treat as a hint, allow manual override |
| Cache results | CSV file on disk keyed by Spotify track ID, loaded into memory | Single-process local app - no concurrency concerns |
| Drag & drop timeline with animations | React + dnd-kit + Motion (Framer Motion) | - |

---

## 2. Decisions

Agreed with the product owner on 2026-09-19:

| Topic | Decision |
|---|---|
| Stack | TypeScript full-stack: React + Vite frontend, Node (Express) backend, shared types package |
| Win rule | First team whose timeline reaches **N cards** wins (default 10, configurable per game). The start card counts |
| Playback | **Free play**: starts at the signature position; pause / resume / replay allowed without limit |
| Year source | **Claude knowledge first** (batched structured call). Tracks Claude marks as low confidence get a **second pass with the `web_search` tool** |
| Persistence | Only the song cache (CSV) and the Spotify refresh token are persisted. Games and teams live in browser memory |
| Deployment | Local only (`127.0.0.1`). Single user. No HTTPS, no multi-tenancy |

### Assumptions (not explicitly confirmed - flag if wrong)

1. "Already placed cards are down" means they lie face-up in the timeline row with their year visible; the current card is dragged into a gap between them.
2. All team timelines are visible on one shared screen (hot-seat play on one laptop / TV).
3. A wrongly placed song is discarded for the rest of the game (Hitster rule), not returned to the deck.
4. The year of a song is the **first release year of that recording by that artist** (covers count as the cover's year; remasters, re-releases and compilations map back to the original release).
5. ~~The game ends immediately when a team reaches N cards.~~ Superseded 2026-09-20: the round is played to the end, ties at the top go to a sudden-death tiebreaker (business-logic.md 5.6-5.7).
6. Year override is available inline on the reveal (re-evaluates the current placement) and in a Library page that lists all cached songs.
7. ~~A "Skip song" action exists for tracks that fail to play.~~ Superseded 2026-09-20 by **Reroll**: same mechanics (discard, same team draws again), now a game action with a per-team budget set at setup (default unlimited).

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (127.0.0.1:5173)"]
    UI["React SPA<br/>game state, drag & drop"]
    SDK["Spotify Web Playback SDK<br/>(DRM audio player)"]
  end

  subgraph Server["Node / Express (127.0.0.1:8888)"]
    API["REST API"]
    ENR["Enrichment pipeline"]
    CACHE["Song cache<br/>data/songs.csv"]
    TOK["Token store<br/>data/spotify-token.json"]
  end

  SPA_ACC["Spotify Accounts<br/>accounts.spotify.com"]
  SPA_API["Spotify Web API<br/>api.spotify.com"]
  SPA_STREAM["Spotify streaming"]
  CLAUDE["Claude API<br/>api.anthropic.com"]

  UI -- "/api/*" --> API
  UI -- "getOAuthToken()" --> SDK
  SDK -- "audio" --> SPA_STREAM
  API -- "OAuth code / refresh" --> SPA_ACC
  API -- "playlists, /me, /me/player/play" --> SPA_API
  API --> ENR
  ENR -- "messages.parse (+ web_search)" --> CLAUDE
  ENR <--> CACHE
  API <--> TOK
```

Key boundaries:

- **Secrets never reach the browser.** The Spotify client secret and the Anthropic API key live only in the server process. The browser receives short-lived Spotify access tokens (needed by the Playback SDK) and nothing else.
- **All Spotify Web API calls go through the server**, so token refresh, error mapping and rate limiting live in one place. The browser talks to Spotify only via the Playback SDK.
- **Game state is frontend-only.** The server is stateless apart from the song cache and the token store.

---

## 4. Tech stack and repository layout

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere (Node 22 LTS) | One language, shared DTO types |
| Backend | Express 5 | Small surface, well known; Fastify would be a drop-in alternative |
| Frontend | React 19 + Vite | Fast dev loop, large ecosystem |
| Drag & drop | `@dnd-kit/core` + `@dnd-kit/sortable` | Accessible, pointer + keyboard, works well for "insert into a row" |
| Animation | `motion` (Framer Motion) | Flip / shake / layout animations with little code |
| Styling | Tailwind CSS | Gradients and layout without a design system |
| State | `useReducer` + a small reducer / state machine (`game/reducer.ts`) | The game is a state machine; keep it explicit and testable. Zustand is fine if a global store is preferred |
| Claude | `@anthropic-ai/sdk` + `zod` (`zodOutputFormat`) | Structured outputs with schema validation |
| CSV | `csv-parse` / `csv-stringify` | RFC 4180 quoting for titles containing commas/quotes |
| Tests | Vitest | Rules engine (`rules.ts`), CSV round-trip, URL parsing, enrichment schema |

Proposed layout (npm workspaces):

```
yeetster/
  package.json                 # workspaces: apps/*, packages/*
  .env                         # secrets (git-ignored)
  data/
    songs.csv                  # song cache (optionally committed)
    spotify-token.json         # refresh token (git-ignored)
  docs/
  packages/shared/             # TS types shared by server and web
    src/types.ts               # Song, SongRecord, PlaylistSummary, EnrichmentJob, API DTOs
  apps/server/
    src/
      index.ts                 # bootstrap, static hosting of built SPA (optional)
      config.ts                # env parsing + validation
      routes/                  # auth.ts, playlists.ts, player.ts, songs.ts, enrich.ts
      spotify/                 # client.ts (fetch + refresh), auth.ts, playlists.ts, player.ts
      claude/                  # enricher.ts, prompts.ts, schema.ts
      cache/songCache.ts       # CSV-backed in-memory map
      jobs/enrichmentJobs.ts   # in-memory job registry with progress
  apps/web/
    src/
      api/                     # typed fetch wrappers for /api/*
      spotify/usePlayer.ts     # Web Playback SDK hook
      spotify/fade.ts          # volume ramps for the song-to-song fade (autoplay)
      game/                    # types.ts, rules.ts (pure), reducer.ts, deck.ts
      components/              # Card, Timeline, CurrentCard, PlayerControls, RevealOverlay, TeamSetup, Library
      screens/                 # Login, PlaylistLoad, TeamSetup, Board, GameOver, Library
      App.tsx, main.tsx
```

---

## 5. Configuration

`.env` (already present, git-ignored). Recommended final shape:

```dotenv
# Spotify app (developer.spotify.com/dashboard)
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
SPOTIFY_REDIRECT_URI=http://127.0.0.1:8888/api/auth/callback

# Anthropic
ANTHROPIC_API_KEY=...          # the SDK reads this name automatically

# Local server
PORT=8888
WEB_ORIGIN=http://127.0.0.1:5173
DATA_DIR=./data
```

Notes:

- The current file uses `CLAUDE_API_KEY`. Either rename it to `ANTHROPIC_API_KEY` (recommended - the SDK picks it up with a zero-arg `new Anthropic()`) or pass it explicitly: `new Anthropic({ apiKey: process.env.CLAUDE_API_KEY })`. Update `.env.example` to match.
- `SPOTIFY_REDIRECT_URI` must be added **verbatim** to the Spotify app's Redirect URIs in the developer dashboard. Use `127.0.0.1`, never `localhost`.
- In the Spotify dashboard, the app must have both **Web API** and **Web Playback SDK** ticked under "APIs used".
- The Spotify user must be on the app's allow-list (Development Mode, max 25 users). Already done per the product owner.
- Always open the app at `http://127.0.0.1:5173`, matching `WEB_ORIGIN`.

---

## 6. Spotify integration

### 6.1 Scopes

```
streaming user-read-email user-read-private
user-read-playback-state user-modify-playback-state
playlist-read-private playlist-read-collaborative
```

- `streaming user-read-email user-read-private` - required by the Web Playback SDK.
- `user-modify-playback-state` - `PUT /me/player/play` on the SDK device.
- `user-read-playback-state` - optional diagnostics (`GET /me/player`).
- `playlist-read-*` - not needed for public playlists, but lets the user load their own private playlists at no extra cost.

### 6.2 Authorization Code flow (server-side)

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant A as accounts.spotify.com
  participant W as api.spotify.com

  B->>S: GET /api/auth/login
  S-->>B: 302 accounts.spotify.com/authorize?client_id&scope&redirect_uri&state
  B->>A: user consents
  A-->>B: 302 /api/auth/callback?code&state
  B->>S: GET /api/auth/callback?code&state
  S->>A: POST /api/token (code, client_id:client_secret Basic auth)
  A-->>S: access_token (1h), refresh_token
  S->>W: GET /v1/me
  W-->>S: display_name, product ("premium" | "free" | ...)
  S->>S: persist refresh token to data/spotify-token.json
  S-->>B: 302 WEB_ORIGIN/
```

Token handling:

- Access token + expiry are kept in server memory. Refresh token is persisted to `data/spotify-token.json` so a server restart does not force a new login.
- `getAccessToken()` refreshes when < 60 s of lifetime remain. Refresh uses `grant_type=refresh_token`; Spotify may or may not rotate the refresh token - store whichever comes back.
- `state` is a random nonce kept in memory for the duration of the login; reject mismatches.
- `GET /api/auth/status` returns `{ loggedIn, displayName, product, isPremium }`. The UI blocks game start if `product !== "premium"` with a clear message (the SDK would otherwise fail with `account_error`).
- Single user: there is no session/cookie concept. Anyone on the machine hitting the server is "the user". Acceptable for local use; do not expose the port on a network.

### 6.3 Playlist ingestion

Input: anything a user might paste. Accepted forms:

```
https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc
https://open.spotify.com/intl-de/playlist/37i9dQZF1DXcBWIGoYBM5M
spotify:playlist:37i9dQZF1DXcBWIGoYBM5M
37i9dQZF1DXcBWIGoYBM5M
```

Regex: `/(?:playlist[\/:]|^)([A-Za-z0-9]{22})(?:[?#].*)?$/` applied after trimming; the 22-char base62 ID is what matters.

Fetch:

1. `GET /v1/playlists/{id}?fields=id,name,images,owner(display_name),items(total)` - metadata, 404 handling (private, deleted, or Spotify-editorial in dev mode).
2. Loop `GET /v1/playlists/{id}/items?limit=50&offset=N&fields=next,total,items(is_local,item(id,uri,name,type,duration_ms,is_playable,artists(name),album(name,release_date,release_date_precision,album_type,images)))` until `next` is `null`.
   **Note (verified 2026-09-19):** Spotify renamed this endpoint. The old `/playlists/{id}/tracks` now returns a bare `403 Forbidden` even for your own playlists, the row wrapper key is `item` (was `track`), and the playlist object's paging field is `items` (was `tracks`). The code reads both key names so an older-shaped response still parses.
3. Filter: drop `item === null` (removed), `is_local === true`, `item.type !== "track"` (podcast episodes), `is_playable === false`, `duration_ms < 45000` (too short to play a meaningful snippet - configurable).
4. Deduplicate by `track.id` (same track added twice).
5. Result: `PlaylistSummary { id, name, owner, imageUrl, total, playable: PlaylistTrack[], skipped: { reason, count }[] }`.

`PlaylistTrack` (raw Spotify facts, no enrichment):

```ts
interface PlaylistTrack {
  trackId: string;          // Spotify ID, cache key
  uri: string;              // spotify:track:...
  title: string;
  artists: string[];
  album: string;
  albumType: "album" | "single" | "compilation";
  spotifyReleaseDate: string;      // "1975-10-31" | "1975-10" | "1975"
  spotifyReleaseYear: number;      // parsed from the above, always available
  durationMs: number;
  coverUrl?: string;
}
```

Errors surfaced to the UI: invalid URL, not found / not accessible (with the editorial-playlist explanation), empty after filtering, Spotify 429 (respect `Retry-After`).

### 6.4 Playback (Web Playback SDK)

Browser side (`usePlayer.ts`):

1. Inject `https://sdk.scdn.co/spotify-player.js`; wait for `window.onSpotifyWebPlaybackSDKReady`.
2. `new Spotify.Player({ name: "Yeetster", getOAuthToken: cb => fetch("/api/auth/token").then(r => r.json()).then(t => cb(t.accessToken)), volume: 0.8 })`.
3. Listeners: `ready` (store `device_id`), `not_ready`, `player_state_changed` (position, paused, track), `initialization_error`, `authentication_error`, `account_error` (not Premium), `playback_error`.
4. `player.connect()`. On the first user click, call `player.activateElement()` to satisfy browser autoplay policies.
5. Controls: `player.pause()`, `player.resume()`, `player.seek(ms)`, `player.setVolume(v)`; state via `player.getCurrentState()` and the `player_state_changed` event.

Starting a song (server-proxied so the browser never calls the Web API directly):

```
PUT /api/player/play   { deviceId, uri, positionMs }
  -> PUT https://api.spotify.com/v1/me/player/play?device_id={deviceId}
     body { "uris": ["spotify:track:..."], "position_ms": 52000 }
```

Quirks to handle:

- Right after `ready`, the first `play` can return 404 "Device not found" for a moment. Retry once after ~500 ms.
- `position_ms` must be < track duration; clamp on the server.
- `PUT /me/player/play` returns 204 on success and 403 for non-Premium.
- Replay = call play again with the same `positionMs` (or `player.seek(startMs)` + `resume()` if the same track is loaded - cheaper, no Web API call).
- The SDK player is a normal Spotify Connect device; if the user opens the Spotify desktop app it can steal playback. Not a problem for a local game, just visible in the UI.
- iOS Safari is unreliable with the SDK; document desktop browsers as supported.

Song-to-song fade (autoplay, business-logic.md 5.2 step 8). A real crossfade is impossible: the SDK is one player and the account streams one track at a time. `usePlayer` therefore offers `fadeTo(uri, positionMs)` and `fadeOut()`, built on `spotify/fade.ts`:

1. Ramp the SDK volume of the current song to 0 (`FADE_OUT_MS`, 700 ms); a paused song is just muted.
2. Register a `player_state_changed` waiter, then start the new track the normal way (`PUT /api/player/play`). The Web API answers before audio arrives, so the fade-in waits for a state with the new URI, `paused: false` and `loading: false` (gives up after `TRACK_START_TIMEOUT_MS`).
3. Ramp back up to the slider volume (`FADE_IN_MS`, 1200 ms). Levels follow `fadeLevel` (square-root interpolation, so loudness changes evenly), and every step re-reads the slider value, which a fade never changes.

Each fade takes a generation number; a newer fade or a manual Play / Pause / Resume bumps it, and the running fade stops at its next step. The interrupting control restores the volume itself - after the switch for Play, so the old song does not jump back to full volume first. If the new track fails to start, the faded-out song is paused before the volume is restored.

---

## 7. Song enrichment with Claude

Goal per track: `year` (release year used for the game) and `startMs` (where playback starts), each with a confidence, plus a short note. Runs when a playlist is loaded, before the game starts, so gameplay has zero LLM latency.

### 7.1 Pipeline

```mermaid
flowchart TD
  A[PlaylistTrack list] --> B{in cache?}
  B -- yes --> Z[SongRecord]
  B -- no --> C[Pass 1: batches of 20<br/>messages.parse, knowledge only]
  C --> D{year_confidence == low<br/>or year == null?}
  D -- no --> E[write cache<br/>year_source=claude]
  D -- yes --> F[Pass 2: single track<br/>messages.parse + web_search tool]
  F --> G[write cache<br/>year_source=claude_web]
  C -- batch failed --> H[write cache<br/>year_source=spotify_fallback, flagged]
  E --> Z
  G --> Z
  H --> Z
```

- Batches of 20 tracks, up to 3 batches in flight. A 100-track playlist is 5 pass-1 calls.
- Pass 2 runs one track per call (web search results are long; keep the context per track small). Concurrency 2.
- Every write goes to the cache immediately, so an interrupted job resumes for free next time.
- Progress is exposed as a job (see 7.6).

### 7.2 Model and request settings

| Setting | Value | Reason |
|---|---|---|
| Model | `claude-sonnet-5` for both passes (`CLAUDE_MODEL_PASS1` / `CLAUDE_MODEL_PASS2`) | Both passes are lookup-shaped work; Sonnet 5 is ~2.5x cheaper per token than Opus 5 with no practical accuracy loss here. Set `claude-opus-5` if recall ever disappoints |
| Thinking | adaptive (default) | Helps with remaster / compilation disambiguation |
| `output_config.effort` | `low` for pass 1, `medium` for pass 2 (`CLAUDE_EFFORT_PASS*`) | Output/thinking tokens are the expensive part of pass 1; pass 2 needs a little more judgement to weigh sources |
| `max_tokens` | 16000 | Non-streaming default; a 20-track batch produces ~1.5k output tokens |
| `maxRetries` (client) | 3 | SDK retries 429 / 5xx / connection errors with backoff |
| Structured output | `output_config.format: zodOutputFormat(schema)` via `client.messages.parse()` | Schema-validated JSON, no prompt-side parsing |
| Web search (pass 2 only) | `{ type: "web_search_20260209", name: "web_search", max_uses: 2 }` (`WEB_SEARCH_MAX_USES`) | Dynamic-filtering variant. Each search is billed and its results dominate pass-2 input tokens, so the prompt asks for one targeted query and a second only if inconclusive |
| Prompt caching | `system: [{ type: "text", text, cache_control: { type: "ephemeral" } }]` on both passes (5-minute TTL) | Caches tools + system prompt across the calls of a pass. The real win is in pass 2: a request that carries any `cache_control` marker makes the API cache each web-search result before the next iteration of its server-side loop (and across `pause_turn` resumes), so the search results are read at 10% price instead of being re-processed per iteration. Calls within a job are seconds apart, so the 1-hour TTL would only double the write price |

### 7.3 Output schema (`claude/schema.ts`)

```ts
import { z } from "zod";

export const Confidence = z.enum(["high", "medium", "low"]);

export const TrackEnrichment = z.object({
  track_id: z.string(),
  year: z.number().int().nullable(),            // null = genuinely unknown
  year_confidence: Confidence,
  start_ms: z.number().int().nullable(),        // best guess for a recognisable moment
  start_confidence: Confidence,
  notes: z.string(),                            // <= 1 sentence, e.g. "remaster of 1975 single"
});

export const BatchEnrichment = z.object({
  results: z.array(TrackEnrichment),
});
```

### 7.4 Prompts (`claude/prompts.ts`)

Pass 1 system prompt (stable text - do not interpolate anything per request):

```
You determine release years and good playback start points for songs used in a
music-timeline party game (like Hitster).

For each track you receive Spotify metadata: title, artists, album, album type,
Spotify release date (often a remaster or compilation date - do NOT trust it
blindly), and duration in milliseconds.

Rules for "year":
- The year this recording by this artist was FIRST released (single or album,
  whichever came first).
- Remasters, re-releases, deluxe editions, live re-recordings of studio songs,
  greatest-hits and other compilations map back to the original release year.
- A cover or a distinct new recording counts as its own release year.
- If the Spotify date is plausibly the original release, use it.
- If you are not sure within +/- 1 year, set year_confidence to "low".
  Set year to null only if you cannot even estimate.

Rules for "start_ms":
- Position (in ms from the start) where playback should begin so that the song
  is recognisable quickly: typically the beginning of the first chorus or the
  main hook. If you do not know the song's structure, estimate from typical
  song structure and mark start_confidence "low".
- Must be between 0 and duration_ms - 20000.

Return one result per input track, in the same order, keyed by track_id.
```

Pass 2 system prompt: same rules, plus:

```
You have a web_search tool. Use it (up to 3 searches) to verify the original
release year of this specific recording. Prefer discographies, label/catalogue
listings, Wikipedia single/album pages and Discogs. Report the verified year and
set year_confidence according to how well the sources agree.
```

User message: a compact JSON document, e.g.

```json
{ "tracks": [
  { "track_id": "4u7EnebtmKWzUH433cf5Qv", "title": "Bohemian Rhapsody - Remastered 2011",
    "artists": ["Queen"], "album": "A Night At The Opera (Deluxe Remastered Version)",
    "album_type": "album", "spotify_release_date": "1975-11-21", "duration_ms": 354320 }
]}
```

### 7.5 Code sketch (`claude/enricher.ts`)

```ts
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { BatchEnrichment, TrackEnrichment } from "./schema";
import { PASS1_SYSTEM, PASS2_SYSTEM } from "./prompts";

const client = new Anthropic({ maxRetries: 3 }); // reads ANTHROPIC_API_KEY

// cache_control on the system prompt: caches tools + system, and (pass 2) enables the automatic
// cache breakpoints the API inserts after each server-tool result inside its search loop.
const cached = (text: string) => [{ type: "text", text, cache_control: { type: "ephemeral" } }];

export async function enrichBatch(tracks: PlaylistTrack[]) {
  const response = await client.messages.parse({
    model: "claude-opus-5",
    max_tokens: 16000,
    system: cached(PASS1_SYSTEM),
    output_config: { effort: "medium", format: zodOutputFormat(BatchEnrichment) },
    messages: [{ role: "user", content: JSON.stringify({ tracks: toPromptShape(tracks) }) }],
  });
  if (!response.parsed_output) throw new Error("unparseable enrichment response");
  return response.parsed_output.results;
}

export async function verifyTrack(track: PlaylistTrack) {
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: JSON.stringify({ track: toPromptShape([track])[0] }) },
  ];
  for (;;) {
    const response = await client.messages.parse({
      model: "claude-opus-5",
      max_tokens: 16000,
      system: cached(PASS2_SYSTEM),
      tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }],
      output_config: { effort: "high", format: zodOutputFormat(TrackEnrichment) },
      messages,
    });
    if (response.stop_reason === "pause_turn") {
      // server-side tool loop hit its iteration cap: resend with the assistant turn appended
      messages.push({ role: "assistant", content: response.content });
      continue;
    }
    if (!response.parsed_output) throw new Error("unparseable verification response");
    return response.parsed_output;
  }
}
```

Implementation notes:

- Server-side web search runs in Anthropic's sampling loop; there is no client-side tool loop to write. Handle `pause_turn` as above.
- If a given SDK version does not accept `tools` on `messages.parse()`, use `messages.create()` with the same `output_config.format` and `JSON.parse` the final `text` block, then validate with the Zod schema.
- Post-process every result: clamp `start_ms` to `[0, duration_ms - 20000]`; if `start_ms` is null or `start_confidence` is `low`, use the heuristic `min(45000, round(duration_ms * 0.35))` and record `start_source = heuristic`. Reject years outside `[1900, currentYear]` and treat as null.
- Match results back to inputs by `track_id`, never by array position. Any input missing from the output is retried once individually, then falls back to `spotify_fallback`.
- Error handling chain: `Anthropic.RateLimitError` (already retried by the SDK - if it still surfaces, pause the job 30 s and resume), `Anthropic.AuthenticationError` (fail the job with a config error), `Anthropic.APIError` (mark the batch failed, continue with other batches), network errors (same as API error).
- Optional hardening: Opus 5 supports server-side refusal fallbacks (`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"` on `client.beta.messages`). Refusals are not a realistic outcome for song metadata, so v1 does not enable it; if ever needed it means moving the call to the beta namespace and parsing the text block manually.
- Prompt caching: the system prompt alone (~600 tokens, plus the schema the structured-output feature injects into the system prompt) is around the minimum cacheable prefix (1024 tokens on Sonnet 5, 512 on Opus 5), so the system-prompt cache itself saves little and may silently not be created on Sonnet - that costs nothing. The marker is still required because the API only auto-caches server-tool results within the search loop when the request already has a `cache_control` marker; that is where pass-2 input tokens go. Verify with `EnrichmentJob.usage.cacheReadInputTokens` (shown in the UI as "from cache"): if it stays 0 across a job with pass-2 tracks, something is silently invalidating the prefix (prompts must stay byte-identical - see `claude/prompts.ts`).

### 7.6 Enrichment job and progress

`POST /api/playlists/:id/enrich` creates an in-memory job and returns `{ jobId }`. The UI polls `GET /api/enrich/:jobId` once per second:

```ts
interface EnrichmentJob {
  id: string;
  playlistId: string;
  status: "running" | "done" | "failed";
  total: number;          // playable tracks
  cached: number;         // already in cache before the job
  pass1Done: number;
  pass2Total: number;     // low-confidence tracks queued for web search
  pass2Done: number;
  failed: number;         // tracks that ended up with spotify_fallback
  usage: EnrichmentUsage; // input/output tokens (input includes the cacheRead/cacheCreation parts), web searches, USD estimate
  models: { pass1: string; pass2: string };
  error?: string;
}
```

When `status === "done"`, `GET /api/playlists/:id/songs` returns the fully enriched `Song[]` the game uses. Jobs are held for 10 minutes then dropped.

### 7.7 Cost (order of magnitude, Anthropic list prices)

The job reports real usage (`EnrichmentJob.usage`: input/output tokens with the cached share broken out, web searches, a USD estimate that prices cache reads at 10% and cache writes at 125% of the input price) and the UI shows it when preparation finishes - trust that over these estimates.

- **Pass 1** is cheap: a 20-track batch is ~1.5k input + ~1-2k output tokens. On Sonnet 5 at low effort that is well under a cent per batch - **a few cents per 100 new tracks**.
- **Pass 2 is the cost driver.** Each verified track costs its searches (billed per search, ~$0.01 each) plus the search-result text that lands in the context (thousands of input tokens per search). Budget **~$0.02-0.05 per verified track on Sonnet 5**, roughly 2.5x that on Opus. Prompt caching (7.2) trims the token part: search results from earlier loop iterations are re-read at 10% price rather than re-processed at full price on every iteration.
- The share of tracks that reach pass 2 depends on the repertoire: mainstream English-language pop is mostly high-confidence; niche or non-English catalogues (e.g. Hungarian rock) can send half the playlist to pass 2. A 300-track Hungarian playlist is therefore ~$3-6 on Sonnet, not cents.
- Levers, in order: model (Sonnet vs Opus, 2.5x), `WEB_SEARCH_MAX_USES` (linear in pass-2 cost), and the Message Batches API (50% off tokens, asynchronous - see Future work).
- Everything is cached after the first run; repeat loads of the same playlist cost nothing.

---

## 8. Song cache (CSV)

Location: `${DATA_DIR}/songs.csv`. One row per Spotify track ID. Loaded fully into a `Map<string, SongRecord>` at startup; written back atomically (`songs.csv.tmp` then rename) after every change, debounced by ~250 ms so batch writes coalesce.

Columns:

| Column | Type | Notes |
|---|---|---|
| `track_id` | string | Primary key (Spotify ID) |
| `title` | string | For humans / grep; may contain commas -> always quote via the CSV library |
| `artists` | string | `"; "`-joined |
| `album` | string | |
| `duration_ms` | int | |
| `spotify_release_date` | string | As returned by Spotify |
| `year` | int | The year the game uses |
| `year_confidence` | `high\|medium\|low` | From Claude; `high` when manually set |
| `year_source` | `claude\|claude_web\|manual\|spotify_fallback` | `manual` wins forever - enrichment never overwrites a manual value |
| `start_ms` | int | |
| `start_source` | `claude\|heuristic\|manual` | |
| `notes` | string | Claude's one-liner |
| `updated_at` | ISO 8601 | |
| `cover_url` | string, may be empty | Album cover from Spotify. Added 2026-12-23 as the *last* column so older files and spreadsheets keep their column positions; files without it still load |

Semantics:

- **Read**: cache hit if the row exists, regardless of source. A `spotify_fallback` row is still a hit (the user sees an "unverified" badge in the reveal and can fix it); a "Re-run enrichment for unverified songs" button in the Library forces a retry for those rows only.
- **Write from enrichment**: only if the row is missing or its `year_source` is not `manual`.
- **Manual override** (`PATCH /api/songs/:trackId { year?, startMs? }`): sets the field, the corresponding `*_source = manual`, `year_confidence = high`, `updated_at = now`.
- **Covers**: enrichment writes the track's `coverUrl`. Every Spotify fetch of a playlist (`GET /playlists/:id`, or the fallback fetch behind `/songs` and `/enrich`) calls `SongCache.backfillCovers(summary.playable)`, which sets or refreshes `cover_url` on rows that already exist and leaves `updated_at` alone, because it is not an edit. An enrichment result without a cover (library re-enrichment has no playlist) keeps the row's existing cover.
- **Yeetbox deck** (`GET /api/songs/deck`): `buildLibraryDeck()` turns every row whose `year_source` is not `spotify_fallback` into a `Song` (`uri = spotify:track:<track_id>`, `albumType` defaults to `album`) and returns `LibraryDeck { songs, unverified }`, where `unverified` counts the rows left out. Rows are not re-checked against Spotify, so a since-removed track only shows up when it fails to play (the host rerolls).
- The same recording under two track IDs (album vs. greatest hits) produces two rows and two enrichment calls. Acceptable for v1; a normalised `artist|title` secondary index that reuses a manual year across IDs is listed under Future work.
- The file is human-editable in a spreadsheet when the server is stopped. On load, rows failing validation are logged and skipped, not fatal.
- `data/spotify-token.json` must be git-ignored. `data/songs.csv` is worth committing - it is curated data - but that is a preference, not a requirement.

---

## 9. Backend API

All routes are JSON, prefixed `/api`, served on `http://127.0.0.1:8888`. In development Vite proxies `/api` to the server so the SPA uses relative URLs.

| Method | Path | Purpose |
|---|---|---|
| GET | `/auth/login` | 302 to Spotify consent |
| GET | `/auth/callback` | Code exchange, persist tokens, 302 to `WEB_ORIGIN` |
| GET | `/auth/status` | `{ loggedIn, displayName, product, isPremium }` |
| GET | `/auth/token` | `{ accessToken, expiresAt }` for the Playback SDK (refreshes if needed) |
| POST | `/auth/logout` | Drop tokens in memory and on disk |
| GET | `/playlists/resolve?input=...` | Parse a pasted URL/URI/ID -> `{ playlistId }` or 400 |
| GET | `/playlists/:id` | `PlaylistSummary` (metadata + playable tracks + skip reasons) |
| POST | `/playlists/:id/enrich` | Start enrichment job -> `{ jobId }` |
| GET | `/enrich/:jobId` | `EnrichmentJob` progress |
| GET | `/playlists/:id/songs` | Enriched `Song[]` (cache-joined). 409 if enrichment is still running |
| GET | `/songs` | All cached `SongRecord`s (Library page) |
| GET | `/songs/deck` | Yeetbox: `LibraryDeck { songs: Song[], unverified }` - every cached song with a verified year, plus how many unverified ones were left out |
| PATCH | `/songs/:trackId` | Manual override of `year` and/or `startMs` |
| POST | `/songs/reenrich` | `{ trackIds[] }` - force re-enrichment (e.g. unverified rows) |
| PUT | `/player/play` | `{ deviceId, uri, positionMs }` -> Spotify play on the SDK device |

`Song` (what the game consumes) = `PlaylistTrack` + `{ year, yearSource, yearConfidence, startMs, startSource, notes }`.

Errors use `{ error: { code, message, details? } }` with codes such as `NOT_LOGGED_IN`, `NOT_PREMIUM`, `PLAYLIST_NOT_FOUND`, `PLAYLIST_NOT_ACCESSIBLE`, `SPOTIFY_RATE_LIMITED`, `ENRICHMENT_RUNNING`, `CLAUDE_CONFIG_ERROR`.

---

## 10. Frontend

### 10.1 Screens

1. **Login** - "Connect Spotify" button; after callback shows display name and Premium status. Blocks with a message if not Premium.
2. **Load playlist** - paste box, resolve, show playlist name/cover/track count, "Prepare songs" starts enrichment; progress bar with pass-1 / pass-2 counters and a summary (playable, skipped, unverified). Below it, after an "or", the **Yeetbox** panel (`YeetboxPanel`): it loads `GET /songs/deck` on mount to show the counts, and loads it again on "Play Yeetbox" so a library re-check that has finished in the meantime is included. It is disabled while a playlist is being prepared or when the deck would be empty.
3. **Team setup** - add/remove/rename teams (1-8), pick colour (auto-assigned), set target cards (default 10), rerolls per team, the "Autoplay next song" switch (default on), warning if the deck is small (see business rules). "Start game". The header line names the song source (`SongSource` in `songSource.ts`: a playlist name or Yeetbox); "Change songs" goes back to screen 2.
4. **Board** - all team timelines stacked vertically, active team highlighted; the current mystery card with player controls; Lock button; reveal overlay; "Next team". Scoreboard in the header. While the board is showing, the header (`AppShell`, via its optional `onEndGame` prop) also has "End game": a second click confirms it, then `App` pauses the player and dispatches `END_GAME`.
5. **Game over** - ranking, "Play again (same songs)" and "Change songs". After `END_GAME` (`endedEarly`) it is headed "Game over" with no winner.
6. **Library** - table of cached songs with inline editing of year and start (seconds), filters for source/confidence, "Re-enrich unverified".

### 10.2 State

Game state lives in a reducer (`game/reducer.ts`) with pure rule functions in `game/rules.ts` (unit-tested). The phase machine:

```mermaid
stateDiagram-v2
  [*] --> setup
  setup --> dealing: startGame
  dealing --> listening: drawCard
  listening --> listening: play / pause / replay / move card
  listening --> locked: lock
  listening --> listening: reroll (discard, draw again, same team)
  locked --> revealed: reveal animation done
  revealed --> revealed: overrideYear (re-evaluate)
  revealed --> listening: nextTeam (round not over, or normal stage)
  revealed --> listening: nextTeam (round over, tie at top -> tiebreaker round, others eliminated)
  revealed --> finished: nextTeam (round over, single leader)
  revealed --> finished: nextTeam (deck empty)
  listening --> finished: endGame (header button, endedEarly)
  locked --> finished: endGame
  revealed --> finished: endGame
  finished --> setup: newGame
```

Core types (`packages/shared` or `game/types.ts`):

```ts
interface Team { id: string; name: string; color: string; timeline: Song[]; startTrackId: string; eliminated: boolean; rerollsLeft: number | null }
interface GameConfig { targetCards: number; rerollsPerTeam: number | null; autoplayNext: boolean }   // rerolls: null = unlimited
interface Turn {
  teamId: string;
  song: Song;                 // hidden in UI until revealed
  slotIndex: number | null;   // where the card currently sits in the timeline (null = not placed yet)
  result?: "correct" | "wrong";
}
interface GameState {
  phase: "setup" | "listening" | "locked" | "revealed" | "finished";
  stage: "normal" | "lastRound" | "tiebreaker";   // see rules.resolveAfterTurn()
  tiebreakerRound: number;
  announcement: Announcement | null;               // one-shot UI event (tiebreaker flash)
  config: GameConfig;
  teams: Team[];
  activeTeamIndex: number;
  deck: Song[];               // shuffled once at start
  discard: Song[];
  turn: Turn | null;
  winnerTeamId?: string;
  endedEarly?: boolean;       // finished via END_GAME (host pressed "End game")
}
```

The mystery song's title/year exist in memory during a turn; they are simply not rendered until reveal. This is a hot-seat game, so that is sufficient.

### 10.3 Drag & drop

- Built on `@dnd-kit/core` only: the mystery card is the single `useDraggable` (id `mystery`), and every gap of the active team's timeline is a `useDroppable` (id `gap:<teamId>:<slotIndex>`). Fixed cards are plain elements and cannot be dragged. Collision detection is `closestCenter`, so a drop anywhere near the row lands in the nearest gap.
- Drop targets are the `timeline.length + 1` gaps. While dragging, gaps widen and the hovered one highlights in the team colour; on drop the card renders in that slot (the slot element replaces the gap) and the row re-flows with Motion `layout` animations. Clicking a gap places the card there too.
- The mystery card starts in the bottom dock. **Lock is enabled only when `slotIndex !== null`.**
- Keyboard: dnd-kit's keyboard sensor, plus explicit "Move left / Move right" buttons for a TV-with-remote setup.
- Only the active team's timeline renders droppable gaps; other timelines are read-only and slightly dimmed.

### 10.4 Reveal animation

On Lock:

1. Controls disable; the card flips (rotateY 180deg, ~500 ms) revealing cover art, title, artist, year.
2. Correct: green glow pulse, the card's face becomes its permanent gradient, a small "+1" floats up from the team score.
3. Wrong: short horizontal shake, red tint, then the card scales to 0 / fades (~400 ms) and the timeline gap closes with a layout animation. The correct position is briefly indicated (ghost outline) so players learn.
4. Reveal panel offers "Wrong year? Fix it" (inline number input) and "Next team".

### 10.5 Card visuals

- **Fixed cards**: gradient chosen deterministically from the track ID (hash -> index into a palette of ~12 curated two-stop gradients), large year, small title/artist, subtle cover thumbnail. Consistent across games for the same song.
- **Start card**: same as a fixed card with a tiny "start" badge.
- **Mystery card**: dark/neutral surface with a big "?" and the play button embedded, animated shimmer border in the active team's colour so it clearly stands out from fixed cards.
- **Team header**: colour bar, name, card count / target.

### 10.6 Player controls

Play (from `startMs`), Pause/Resume, Replay (seek to `startMs`), volume slider, a thin progress bar without timestamps to keep the UI clean. Music keeps playing through the reveal; "Next team" pauses it. With `config.autoplayNext`, `BoardScreen` instead sets a pending flag, and an effect calls `player.fadeTo()` for the newly drawn song once `NEXT_TEAM` has produced it (so the song comes from the reducer, not from peeking at the deck); when the press ends the game it calls `player.fadeOut()`. Rerolls still pause.

---

## 11. Local development

```bash
npm install
npm run dev            # concurrently: apps/server (tsx watch, :8888) + apps/web (vite, :5173)
```

- Vite config: `server.host = "127.0.0.1"`, `server.proxy["/api"] = "http://127.0.0.1:8888"`.
- `npm run build` builds the SPA into `apps/web/dist`; the server serves it statically so `npm start` runs everything on `:8888` if preferred. The OAuth callback already lives on the server port, so no extra redirect URI is needed for that mode.
- `npm test` runs Vitest (rules, deck, CSV, URL parsing, schema post-processing).
- Optional: an `eval/` script with ~30 tracks of known release year to sanity-check prompt changes (accuracy in exact year and within +/- 1).

---

## 12. Error handling and edge cases

| Situation | Behaviour |
|---|---|
| Not logged in | Every `/api/*` except auth returns 401 `NOT_LOGGED_IN`; UI routes to Login |
| Access token expired mid-game | Server refreshes transparently; the SDK calls `getOAuthToken` again on `authentication_error` |
| Not Premium | `/auth/status.isPremium=false` -> UI blocks; SDK `account_error` surfaced as a toast if it still happens |
| Playlist 404 | Message explains private/deleted **or Spotify-editorial playlist in dev mode**, with a hint to copy the tracks into a personal playlist |
| Playlist has < teams + 1 playable songs | Team setup refuses to start |
| Track will not play (`playback_error`, region lock) | "Reroll" discards it; same team draws again |
| Claude unavailable | Job fails for those batches; tracks get `spotify_fallback`; game is still playable, reveal shows "unverified" |
| Enrichment interrupted (server restart) | Cache already has partial results; re-running the job only processes the remainder |
| Spotify 429 | Honour `Retry-After` in the server client; the UI shows "Spotify is rate limiting, retrying..." |
| Browser without Widevine (e.g. some Brave setups) | SDK `initialization_error`; show a "use Chrome/Edge/Firefox" message |

---

## 13. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Claude's `start_ms` is a guess | Snippet starts in an intro/verse instead of the hook | Heuristic fallback, free-play controls (replay/seek), manual override in Library |
| Wrong year from Claude for obscure tracks | Unfair placement | Web-search second pass, confidence badge, inline override that re-evaluates |
| Spotify policy changes for dev-mode apps | Playback or playlist endpoints stop working | All Spotify access is in one server module; SDK is the only playback dependency |
| Spotify editorial playlists blocked | Users paste a popular Spotify playlist and get 404 | Clear error text + "copy into your own playlist" hint |
| Web Playback SDK browser support | No audio on iOS / some browsers | Document desktop Chrome/Edge/Firefox; detect `initialization_error` |
| Zero-persistence games | A page refresh kills a running game | Keep the reducer state mirrored to `sessionStorage` (cheap) - listed in Future work |

---

## 14. Future work (explicitly out of v1)

- Persist the running game to `sessionStorage` / resume after refresh.
- Hitster-style bonus tokens (guess artist/title). (The finish-the-round + tiebreaker end game shipped 2026-09-20.)
- Normalised `artist|title` secondary cache key so manual fixes carry across duplicate recordings.
- SQLite instead of CSV if the cache grows past a few thousand rows or multi-process access is needed.
- Server-sent events instead of polling for enrichment progress.
- **Message Batches API** for enrichment: 50% off all tokens, but asynchronous (most batches finish within an hour, up to 24 h). Would be an opt-in "prepare in the background" mode: submit pass 1 (and pass 2) as batches, persist the batch IDs under `data/` so a server restart can resume, poll every minute. Right for preparing a big playlist the day before, wrong for paste-and-play.
- Hosted deployment (HTTPS redirect URI, real sessions, per-user token storage, Spotify extended quota mode).
- Mobile companion view (each team on its phone) - would need shared game state on the server.

---

## 15. Suggested build order

1. Workspace scaffold, `.env` loading, health endpoint, Vite proxy.
2. Spotify auth (login, callback, status, token, refresh persistence) + Premium check UI.
3. Playlist resolve + ingestion + filtering; show track list.
4. CSV cache module with tests.
5. Claude pass 1 + job/progress UI; then pass 2 with web search.
6. Web Playback SDK hook + play endpoint; a "play this track from X" debug page.
7. Game rules engine (pure functions + tests), reducer, team setup.
8. Board: timelines, dnd-kit placement, lock, reveal animation, next team, game over.
9. Library page with overrides and re-enrichment.
10. Polish: gradients, mystery card styling, keyboard placement, error toasts.
