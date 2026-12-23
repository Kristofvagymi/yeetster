# Yeetster - Business Logic

This document defines *what* the game does: concepts, rules, flows and edge-case policies,
independent of implementation. The implementation approach is in
[technical-documentation.md](technical-documentation.md).

Rules marked **(decided)** were confirmed by the product owner on 2026-09-19 (or on the date given).
Rules marked **(assumed)** are reasonable defaults that can be changed before implementation.

---

## 1. Concept

Yeetster is a hot-seat party game played on one screen. Teams listen to songs from a Spotify
playlist and place them into their own chronological timeline without knowing the title,
artist or year. A correctly placed song stays and grows the timeline; a wrong one is lost.
The first team to build a timeline of N songs wins.

It follows the Hitster board game, replacing the physical cards and QR codes with a
Spotify playlist, and using Claude to determine the release year of each song.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Song** | A track from the loaded playlist together with its game year and playback start position |
| **Year** | The release year used for placement: the year *this recording by this artist* was first released **(assumed)** |
| **Signature start** | The position in the track where playback begins - ideally the first chorus / hook. A hint, not a rule |
| **Card** | The visual representation of a song. A card is either **fixed** (placed, face-up, year visible) or the **mystery card** (the song currently being placed; title/artist/year hidden) |
| **Timeline** | A team's ordered row of fixed cards, sorted by year from left (oldest) to right (newest) |
| **Start card** | The one face-up card each team receives at game start |
| **Deck** | The shuffled pool of songs not yet drawn |
| **Discard** | Songs that were drawn and are out of the game (wrong placement or rerolled) |
| **Team** | A named group of players sharing one timeline. Teams exist for a single game only |
| **Turn** | One team drawing one mystery card, placing it and resolving the result |
| **Round** | Every team having taken one turn |
| **Lock** | The team's final commitment to a placement. After Lock the card cannot be moved |
| **Reveal** | The moment the mystery card shows its title, artist and year, and the result is shown |
| **Target** | The number of cards (N) a timeline must reach to trigger the final round **(decided, default 10)** |
| **Final round** | Once a team reaches the target, the current round is finished so every team has had the same number of turns |
| **Tiebreaker** | Sudden-death rounds between teams tied at the top after the final round; everyone else is eliminated |
| **Reroll** | Swapping the mystery song for a new one without losing the turn |
| **Song library** | The persistent cache of all songs ever enriched, with their years and start positions |

---

## 3. Actors

- **Host** - the person operating the laptop: logs in with their Spotify Premium account, pastes the playlist, creates teams, presses Lock/Next on behalf of the active team, and may correct years.
- **Teams** - the players. They listen, discuss and decide where the card goes. They do not need Spotify accounts.

There is exactly one Spotify account per app instance (the host's). This account must be Premium; the app refuses to start a game otherwise, because Spotify playback of full tracks in a browser requires Premium.

---

## 4. Before the game

### 4.1 Connect Spotify

1. Host presses "Connect Spotify" and consents on Spotify's page.
2. The app shows the host's display name and whether the account is Premium.
3. The login is remembered across restarts of the app until the host logs out.

### 4.2 Load a playlist

1. Host pastes a playlist link (`open.spotify.com/playlist/...`, `spotify:playlist:...` or the bare ID).
2. The app shows the playlist name, cover and how many tracks are usable.
3. Not every entry in a playlist is a usable song. The following are **skipped** and reported with a count:
   - local files (not streamable),
   - podcast episodes,
   - tracks that were removed from Spotify,
   - tracks shorter than 45 seconds **(assumed threshold)**,
   - duplicate entries of the same track.
4. Spotify's own editorial playlists ("Today's Top Hits", "This Is ...", Daily Mixes) cannot be read by this app. The host sees a message explaining this and suggesting to copy those tracks into a personal playlist first.

### 4.3 Prepare songs (year lookup)

Every usable song needs a year and a signature start. This happens once per song, before the game, and is stored in the song library for good.

1. Songs already in the library are used as-is (no lookup, no cost, instant).
2. New songs are sent to Claude in batches. Claude returns, per song: the year, a confidence (high / medium / low), a suggested start position, and a one-line note (e.g. "2011 remaster of a 1975 single").
3. Songs Claude marks as **low confidence** (or cannot date) get a second, more thorough lookup where Claude verifies the year using web search **(decided)**.
4. If a lookup fails entirely (service down), the song falls back to the year of the Spotify album and is flagged **unverified**. It remains playable; the flag is visible on reveal so the host can correct it.
5. The host sees a progress indicator and a final summary: usable songs, skipped (by reason), unverified.

Which year is "the year" **(assumed)**:

| Situation | Year used |
|---|---|
| Original studio release | Its release year |
| Single released before the album | The single's year |
| Remaster / deluxe / anniversary edition | Year of the original release |
| Greatest-hits or other compilation | Year of the original release |
| Cover version by a different artist | Year of the cover |
| Live version | Year that live recording was released |
| Feature / remix credited as a distinct recording | Year of that recording |

Rationale: this is what a Hitster card would print, and it is what players intuitively argue about ("this song is from the 80s!").

### 4.3a Instead of 4.2-4.3: Yeetbox **(decided 2026-12-23)**

**Yeetbox** is a game mode that skips the playlist and shuffles every song already in the song library (section 7), so a host who has prepared a few playlists can play all of them mixed together.

1. The playlist screen offers it below the playlist box, with the number of songs it would use. There is nothing to prepare: every library song already has a year and a start.
2. Songs with an **unverified** year (Spotify fallback) are **left out** and only counted ("12 with unverified years left out"). Fixing one in the library, or re-checking it, brings it back into Yeetbox.
3. An empty library (or one where every song is unverified) cannot start Yeetbox; the screen says why.
4. From here it continues with 4.4. The deck is the whole verified library, shuffled at game start like any deck; "Play again" reshuffles the same songs.
5. Album covers show only for songs whose playlist was loaded since covers started being remembered (section 7); the rest play without art.
6. Library songs are not re-checked against Spotify before the game, so a track that has since become unavailable fails to play. The host rerolls it (5.5).

### 4.4 Set up teams

1. Host adds 1 to 8 teams **(assumed range)**, names them (default "Team 1", "Team 2", ...) and each gets an auto-assigned colour. One team is allowed for solo practice; two or more for a real game.
2. Host sets the **target** (default 10 cards) **(decided)**, the **rerolls per team** (default unlimited; see 5.5) and **autoplay next song** (default on; see 5.2 step 8).
3. The app checks the deck size:
   - Hard minimum: usable songs >= number of teams + 1 (one start card each plus something to play). Otherwise the game cannot start.
   - **Reachable maximum**: with `S` songs and `T` teams, the most cards any team can collect (even with perfect play) is `floor((S - 1) / T) + 1`, because the `S - T` draws are dealt round-robin. The setup screen shows this number, defaults the target to it when the playlist is small, and warns (with a one-click "Use N") when the chosen target is above it. Starting anyway is allowed - the game then ends when the deck runs out and most cards wins.
   - Soft note when the target is reachable but only with mostly right answers: `S < T + 1.5 x T x (target - 1)` (about two thirds of placements succeeding). Example: 8 songs and 2 teams - target 3 is comfortable, 4 is tight, 5+ is unreachable.
4. "Start game".

Teams and their names are not persisted anywhere. A new game starts from an empty setup screen (with a convenience "same teams as last game" pre-fill while the page is open **(assumed)**).

---

## 5. The game

### 5.1 Dealing

1. All usable songs are shuffled once into the deck. Song order is random **(decided)**.
2. Each team draws one song from the deck as its **start card**. It is placed face-up in the team's timeline with its year visible. The start card counts towards the target.
3. Team order is the order in which teams were created. Team 1 goes first.

### 5.2 A turn

```mermaid
flowchart LR
  D[Draw mystery card] --> L[Listen & discuss<br/>play / pause / replay]
  L --> P[Drag card into a gap<br/>of own timeline]
  P --> K[Lock]
  K --> R[Reveal: title, artist, year]
  R -->|correct| S[Card stays, becomes fixed]
  R -->|wrong| X[Card removed to discard]
  L -->|Reroll| D
  S --> W{Timeline reached target?}
  W -->|yes| F[Final round: remaining teams<br/>get their last turn]
  W -->|no| N[Next team]
  X --> N
  F --> E{Round complete:<br/>one team with most cards?}
  E -->|yes| WIN[Game over - that team wins]
  E -->|no| T[Tiebreaker round<br/>between the tied teams]
  T --> E
```

1. **Draw.** The active team's timeline is highlighted. The next song from the deck becomes the mystery card. Nothing that identifies the song is shown: no title, artist, year, album or cover art.
2. **Listen.** Pressing Play starts the song at its signature start. The team may pause, resume and replay from the signature start as often as they like; there is no time limit **(decided)**. The other teams may listen too - it is a party game - but only the active team places.
3. **Place.** The mystery card is dragged into one of the gaps of the active team's timeline: before the first card, between any two cards, or after the last card. It can be moved between gaps freely until Lock. It cannot be dropped into another team's timeline.
4. **Lock.** Available only once the card sits in a gap. Lock is final: the card can no longer be moved.
5. **Reveal.** The card flips and shows cover art, title, artist and year. The result is evaluated immediately.
6. **Resolve.**
   - **Correct** - the card stays where it is, turns into a fixed card with its permanent colours, and the team's count goes up by one.
   - **Wrong** - the card is visibly rejected and removed. The song goes to the discard pile and does not return in this game **(assumed)**. The timeline closes the gap. The position where it would have been correct is briefly indicated so players learn.
7. **Target check.** If the placement was correct and the timeline now has `target` cards, the game enters its **final round**: it does not end yet. Every team that has not had its turn in this round still plays it, so all teams get the same number of turns **(decided 2026-09-20)**. What happens when the round is complete is described in 5.6 and 5.7.
8. **Next team.** The host presses "Next team". Music stops. The next team in order becomes active and draws.
   - With **autoplay next song** switched on at setup **(decided 2026-12-23, default on)**, the music does not stop: the revealed song fades out and the next team's mystery song starts by itself at its signature start, fading in. The team can still pause, replay or reroll it as usual. When the press ends the game instead (a winner, or the deck is empty), the song just fades out.
   - The two songs never overlap - Spotify plays one stream at a time - so there is a short quiet moment between them while the next song loads. "Play again" keeps the setting.

### 5.3 The placement rule

A card with year `Y` placed between a left neighbour `L` and a right neighbour `R` is correct when:

- `L.year <= Y` (or there is no left neighbour), **and**
- `Y <= R.year` (or there is no right neighbour).

Consequences:

- **Equal years are always accepted.** If the timeline holds a 1984 card and the mystery card is from 1984, placing it directly left *or* right of that card is correct.
- Because every card in a timeline was placed correctly, a timeline is always sorted oldest to newest, so only the two neighbours need checking.
- A wrong placement never modifies the timeline.

Examples (timeline years shown, `[?]` is the mystery card):

| Timeline before | Mystery year | Placed as | Result |
|---|---|---|---|
| 1978, 1995 | 1985 | 1978, [?], 1995 | correct |
| 1978, 1995 | 1985 | [?], 1978, 1995 | wrong |
| 1978, 1995 | 1995 | 1978, [?], 1995 | correct (equal year) |
| 1978, 1995 | 1995 | 1978, 1995, [?] | correct (equal year) |
| 2003 | 1960 | [?], 2003 | correct |
| (only start card 1990) | 2015 | 1990, [?] | correct |

### 5.4 Correcting a year during the reveal

Years come from Claude and are occasionally wrong. **(decided: years can be overwritten and the overwrite is saved)**

1. On the reveal, the host may press "Wrong year?" and enter the correct year.
2. The correction is saved to the song library immediately and permanently. Future games (and future lookups) use the corrected year; automatic lookups never overwrite a manual correction.
3. The current placement is **re-evaluated with the corrected year** before the turn ends:
   - wrong -> correct: the card is reinstated and stays; the win check runs again;
   - correct -> wrong: the card is removed;
   - no change: nothing happens.
4. Corrections apply only to the mystery card of the current turn. Cards already fixed in a timeline are not retroactively moved, even if their year is corrected later in the library; the timeline is what the players saw.

The signature start can also be corrected (from the song library page), which affects future plays of that song.

### 5.5 Rerolling a song **(decided 2026-09-20)**

While listening (before Lock) the active team may press **Reroll**: the mystery song goes to the discard pile and the same team draws a new one - its turn continues. Typical reasons: the song already came up in the last game, or Spotify refuses to play it. Rerolls are logged in the turn history.

The number of rerolls per team per game is set at game setup: **unlimited (default)**, or 0, 1, 2, 3 or 5. With a limit, the remaining count is shown next to the team and on the Reroll button; at 0 the button is disabled. (The earlier "Skip song" host action is folded into Reroll.)

### 5.6 Game end

The game ends when either:

1. A **round is complete** after a team has reached the target and exactly one team holds the most cards -> that team **wins**; or
2. A **tiebreaker** (5.7) produces a single leader -> that team **wins**; or
3. The deck is empty when a team would draw -> the game ends and teams are **ranked by number of cards**. Ties share the rank.
4. The host presses **End game** in the header (shown only while a game is on the board) and confirms -> the music stops and the game ends at once with the same ranking as 3, headed "Game over" **(decided 2026-12-23)**. Nobody is declared the winner, because the round may be unfinished. Only fixed cards count: a mystery card still being placed or mid-reveal is dropped.

"Round complete" means the last team in turn order (skipping eliminated teams) has played, so every team had the same number of turns.

### 5.7 Tiebreaker **(decided 2026-09-20)**

If, when the final round completes, two or more teams share the highest card count:

1. Every team with fewer cards is **eliminated** - its timeline stays on screen, greyed out, and it takes no more turns.
2. The tied teams enter a **sudden-death tiebreaker round** in the normal turn order. A full-screen "TIEBREAKER" animation announces it (it dismisses itself after a few seconds; a click dismisses it early). The header shows "Tiebreaker round N".
3. Each tied team takes one turn. When the tiebreaker round completes, the "most cards" rule is applied again: one leader wins; if several teams are still level (everyone scored, or everyone missed), those teams play another tiebreaker round and anyone who fell behind is eliminated.
4. Rerolls and year corrections work exactly as in normal turns.
5. If the deck runs out during a tiebreaker the game ends with the normal ranking (rule 5.6.3).

Examples with target 10:

| Situation at the end of the final round | Outcome |
|---|---|
| A 10, B 9, C 8 | A wins |
| A 10, B 10, C 8 | C eliminated; tiebreaker A vs B |
| Tiebreaker: A scores (11), B misses (10) | A wins |
| Tiebreaker: A misses (10), B misses (10) | Another tiebreaker round, A vs B |
| Tiebreaker: A scores, B scores, C misses (3-way) | C eliminated; A vs B continue |

The game-over screen shows the final timelines of all teams (a nice recap of the songs), the ranking, and offers "Play again with the same songs" (new shuffle, new start cards, same teams) or "Change playlist".

---

## 6. Information hiding

During a turn the following are hidden for the mystery card: title, artist, album, cover art, year, track duration and current playback position (a progress bar without numbers is fine). All of these are shown on reveal.

Fixed cards always show year, title and artist; cover art is shown small.

This is a hot-seat game on a shared screen; hiding is a UI concern, not a security one.

---

## 7. Song library (cache) behaviour

The song library is the persistent memory of the app.

| Rule | Behaviour |
|---|---|
| Identity | One entry per Spotify track. The same recording appearing as two different Spotify tracks (album vs. compilation) is two entries **(assumed for v1)** |
| Creation | An entry is created the first time a song is prepared for a game |
| Sources | Each year is tagged with where it came from: Claude (knowledge), Claude with web verification, manual correction, or Spotify fallback (unverified) |
| Manual wins | A manually corrected year or start is never changed by automatic lookups |
| Re-verify | The host can trigger a fresh lookup for all unverified songs from the library page |
| Editing | The library page lists every song with year, confidence, source, start position (seconds) and note. Year and start are editable inline |
| Covers | Each entry remembers its album cover, refreshed every time a playlist containing the song is loaded. Entries created before covers were remembered (2026-12-23) get theirs the next time their playlist is loaded. This is not an edit: it does not change the "updated" time |
| Yeetbox | The library doubles as a deck: Yeetbox (4.3a) plays every entry whose year is not unverified |
| Portability | The library is a single CSV file; it can be backed up, shared with a friend, or edited in a spreadsheet while the app is stopped |

---

## 8. Team and turn housekeeping

- Team order is fixed for the game. There is no skipping of teams.
- A team's name and colour can be edited during the game from the scoreboard (cosmetic, no rule effect) **(assumed)**.
- Removing a team mid-game is not supported; start a new game instead.
- The scoreboard always shows, for every team: name, colour, current card count and the target.
- A short turn log ("Team A placed 1987 - correct", "Team B skipped a song") is visible on the board for the current game only.

---

## 9. Non-goals for version 1

- Hitster tokens / bonus actions (guess artist and title for extra tokens, stealing a placement).
- Multiple devices (each team on their own phone).
- Saving or resuming games; player accounts; statistics across games.
- Using the host's Spotify account on behalf of other people or sharing the app over the network.
- Songs from anything other than a Spotify playlist or the song library (Yeetbox) - no albums, artist pages or search.
- Precise, beat-accurate signature starts. The start position is a best guess plus a manual override.

---

## 10. Open questions

None blocking. The **(assumed)** items above are the defaults that will be built unless changed; the ones most worth a second look:

1. Wrong cards discarded vs. returned to the deck (default: discarded).
2. Whether a corrected year should retroactively move already-fixed cards (default: no).
3. Team count range 1-8 and the 45-second minimum track length.
