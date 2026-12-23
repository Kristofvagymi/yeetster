# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Yeetster is a local, single-user, Hitster-style music timeline party game built on Spotify playlists. Teams hear a mystery song, drag it into their timeline, lock it in, and see if they were right. Release years come from Claude (with a web-search second pass for low-confidence songs) and are cached forever in `data/songs.csv`.

The design docs are the source of truth for behaviour and were kept in sync with the code:
- `docs/business-logic.md` - game rules (placement rule, final round, tiebreaker, reroll, year-correction semantics). Read this before touching `apps/web/src/game/`.
- `docs/technical-documentation.md` - architecture, Spotify/Claude integration details, API routes, known Spotify API quirks.

## Commands

```bash
npm install
npm run dev              # server (tsx watch, http://127.0.0.1:8888) + web (Vite, http://127.0.0.1:5173) together
npm test                 # vitest in both workspaces
npm run typecheck        # tsc --noEmit in both workspaces (this is the "lint"; there is no eslint/prettier config)
npm run build            # builds apps/web/dist; `npm start` then serves it from the server on :8888
```

Single workspace / single test:

```bash
npm test -w @yeetster/server
npx vitest run --root apps/web src/game                    # one directory
npx vitest run --root apps/server src/cache/songCache.test.ts
npx vitest run --root apps/web -t "tiebreaker"             # by test name
```

Notes:
- The server never gets compiled; both `dev` and `start` run `tsx` directly on `src/index.ts`. `typecheck` is the only place TS errors surface for the server.
- Server tests get fake env vars from `apps/server/vitest.config.ts`; they never read `.env`.
- `apps/web/src/screens/BoardScreen.test.tsx` runs in jsdom (per-file `// @vitest-environment jsdom`) and sets `MotionGlobalConfig.skipAnimations = true` so `AnimatePresence` exits finish under fake timers - copy that pattern for any new component test that uses `motion`.
- Always open the app at `127.0.0.1`, never `localhost` (Spotify rejects `localhost` redirect URIs and the token/cookie-free design assumes one origin).

## Architecture

npm workspaces: `packages/shared` (types only, imported as TS source by both sides), `apps/server` (Express 5), `apps/web` (React 19 + Vite + Tailwind v4 + dnd-kit + motion).

**Trust boundary:** the browser never talks to the Spotify Web API or to Anthropic. It only receives short-lived Spotify access tokens (`GET /api/auth/token`) for the Web Playback SDK. All Web API calls, token refresh, and Claude calls live in the server. Keep it that way.

**Server request path** (`apps/server/src`):
- `config.ts` loads `.env` from the repo root and validates it with zod; the process exits on a bad config. All tunables (models, effort, batch sizes, web-search cap) are env vars with defaults here.
- `spotify/client.ts` is the single Spotify HTTP wrapper (401 -> refresh once, 429 -> honour `Retry-After`). Non-2xx throws `SpotifyHttpError`; callers map it to `ApiError` (`lib/errors.ts`) which the Express error handler turns into `{ error: { code, message } }`.
- `spotify/playlists.ts` - **uses `GET /playlists/{id}/items`, not `/tracks`**. Spotify renamed the endpoint (old path returns a bare 403), the row wrapper is `item` (was `track`), and the playlist paging field is `items` (was `tracks`). The code reads both names; do not "simplify" it back.
- `routes/*` are thin; `context.ts` wires the `SongCache`, `EnrichmentJobs`, and an in-memory map of loaded playlists (so `/songs` and `/enrich` do not re-fetch from Spotify).

**Enrichment pipeline** (`claude/enricher.ts` + `jobs/enrichmentJobs.ts`):
- Pass 1: batches of tracks -> `client.messages.parse()` with `zodOutputFormat(BatchEnrichment)`, knowledge only. Results are matched back by `track_id`, never by position; missing tracks are retried singly, then fall back to the Spotify album year flagged `spotify_fallback`.
- Pass 2: tracks with `year_confidence: "low"` or no year -> one call each with the `web_search_20260209` server tool; handles `stop_reason === "pause_turn"` by echoing the assistant turn back. Pass 2 (search-result tokens) is the cost driver, not pass 1.
- Both passes send `system` as a text block with `cache_control: { type: "ephemeral" }`. Keep that marker: the API only auto-caches web-search results between iterations of its server-side loop when the request already carries a `cache_control` marker, which is where pass-2 input tokens go. `CallUsage`/`EnrichmentUsage` break out `cacheReadInputTokens`/`cacheCreationInputTokens` (both included in `inputTokens`) and `estimateUsd` prices them at 10% / 125%.
- Every result is written to the cache immediately, so an interrupted job resumes for free.
- Jobs are in-memory, polled via `GET /api/enrich/:jobId`, and report token/search usage plus a USD estimate.
- Prompts in `claude/prompts.ts` must stay free of per-request values. The "which year" rule (first release of *this recording*; remasters/compilations map back; covers count as their own) is encoded there and in `docs/business-logic.md` 4.3 - change both together.

**Song cache** (`cache/songCache.ts`): CSV at `data/songs.csv`, fully loaded into a `Map`, written atomically (tmp + rename) with a debounce. Invariant: a row whose `year_source`/`start_source` is `manual` is never overwritten by enrichment (`upsertFromEnrichment` merges around it). Rows that fail validation are skipped with a warning, never fatal - people edit this file in spreadsheets. New columns go at the end (`cover_url` is last) and must be optional, so older files still load.

**Yeetbox** (game mode: the whole library as a deck, no playlist): `GET /api/songs/deck` -> `buildLibraryDeck()` in `routes/songs.ts`, which leaves out `spotify_fallback` rows and only counts them. The CSV only gets covers from playlists: every Spotify playlist fetch in `routes/playlists.ts` calls `cache.backfillCovers()`, which deliberately does not bump `updated_at`. On the web side, `songSource.ts` (`SongSource`, `YEETBOX_NAME`) replaces "the current playlist" wherever the UI names where the songs came from.

**Game engine** (`apps/web/src/game/`): the whole game is a pure reducer (`reducer.ts`) over `GameState`, with rule helpers in `rules.ts`. Nothing game-related is persisted or sent to the server. Key invariants:
- A timeline is always sorted by year, so placement correctness only checks the two neighbours (`isPlacementCorrect`); equal years are valid on either side.
- `stage` (`normal | lastRound | tiebreaker`) is separate from `phase`. Reaching the target does not end the game; `resolveAfterTurn()` decides at each round wrap whether one leader wins, or the tied leaders continue and the rest are `eliminated`. The reveal panel and the reducer both call `resolveAfterTurn` so the UI text and the actual transition can never disagree.
- `OVERRIDE_YEAR` (reveal-time correction) re-evaluates the current placement against the timeline *without* the card, then re-inserts or discards - it must not shift already-fixed cards.
- `announcement` is a one-shot UI event (currently only the tiebreaker flash) keyed by an incrementing `id`; components react to id changes, not to presence.

**Board UI** (`screens/BoardScreen.tsx`, `components/Timeline.tsx`): dnd-kit core only - one `useDraggable` (the mystery card, id `mystery`) and one `useDroppable` per gap (`gap:<teamId>:<slotIndex>`), collision `closestCenter`. The mystery element *replaces* the gap element at its slot, which is what makes Motion's `layout` animations close the gap on removal. Clicking a gap places the card too. The dock's `REVEAL_DONE` is dispatched by a timer after the flip animation; `hideWrongCard` is local UI state that lets a wrong card shake before its exit animation.

**Player** (`spotify/usePlayer.ts`): wraps the Spotify Web Playback SDK. Starting a track goes through `PUT /api/player/play` (server retries the "device not found" 404 that happens right after `ready`); pause/resume/seek are local SDK calls. Track identity is compared via `linked_from?.uri ?? uri` because Spotify relinks tracks regionally. Autoplay (`config.autoplayNext`, default off) uses `fadeTo`/`fadeOut`: volume ramps on the one SDK player (a true crossfade is impossible, the account streams one track), with the fade-in waiting for the SDK to report the new track playing and loaded. Fades are cancelled by a generation counter that manual Play/Pause/Resume bump; a fade only ever scales the real volume relative to the slider value (`volumeRef`), never changes it.

## Data files

- `data/songs.csv` - the song library; safe to commit, safe to hand-edit while the server is stopped.
- `data/spotify-token.json` - refresh token, git-ignored; delete it to force a re-login.
- `.env` - see `.env.example` for every variable and default. `ANTHROPIC_API_KEY` is the name the SDK expects (an earlier `CLAUDE_API_KEY` name was retired).
