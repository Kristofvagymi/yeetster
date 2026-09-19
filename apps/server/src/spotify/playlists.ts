import type { PlaylistSummary, PlaylistTrack, SkipReason } from "@yeetster/shared";
import { config } from "../config.js";
import { ApiError } from "../lib/errors.js";
import { SpotifyHttpError, spotifyFetch } from "./client.js";

const PLAYLIST_ID_RE = /^[A-Za-z0-9]{22}$/;

/** Accepts open.spotify.com URLs (with or without /intl-xx/), spotify: URIs and bare IDs. */
export function parsePlaylistInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (PLAYLIST_ID_RE.test(trimmed)) return trimmed;

  const uri = /^spotify:playlist:([A-Za-z0-9]{22})$/.exec(trimmed);
  if (uri) return uri[1];

  try {
    const url = new URL(trimmed);
    if (!/(^|\.)spotify\.com$/.test(url.hostname)) return null;
    const m = /\/(?:intl-[a-z]{2,3}\/)?playlist\/([A-Za-z0-9]{22})(?:\/|$)/.exec(url.pathname);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

interface SpotifyImage {
  url: string;
  width: number | null;
  height: number | null;
}

interface SpotifyPlaylistMeta {
  id: string;
  name: string;
  images: SpotifyImage[] | null;
  owner: { display_name?: string | null };
  /** Current API name of the paging object. */
  items?: { total: number };
  /** Pre-2026 name, kept so an older API response still parses. */
  tracks?: { total: number };
}

export interface SpotifyPlaylistTrackObject {
  id: string | null;
  uri: string;
  name: string;
  type: string;
  duration_ms: number;
  is_playable?: boolean;
  artists: { name: string }[];
  album: {
    name: string;
    release_date: string;
    release_date_precision: string;
    album_type: string;
    images: SpotifyImage[];
  };
}

/**
 * One row of GET /playlists/{id}/items. Spotify renamed the wrapper key from `track` to `item`
 * when it moved the endpoint from /tracks (which now returns 403) to /items; accept both.
 */
export interface SpotifyPlaylistItem {
  is_local: boolean;
  item?: SpotifyPlaylistTrackObject | null;
  track?: SpotifyPlaylistTrackObject | null;
}

interface SpotifyPage<T> {
  items: T[];
  next: string | null;
  total: number;
}

function mapPlaylistError(err: unknown, playlistId: string): never {
  if (err instanceof SpotifyHttpError) {
    if (err.status === 404) {
      throw new ApiError(
        404,
        "PLAYLIST_NOT_FOUND",
        `Playlist ${playlistId} was not found. It may be private, deleted, or a Spotify-owned editorial playlist ` +
          `(those are not accessible to development-mode apps - copy its tracks into a playlist of your own).`,
      );
    }
    if (err.status === 403) {
      throw new ApiError(403, "PLAYLIST_NOT_ACCESSIBLE", `Spotify refused access to playlist ${playlistId}.`);
    }
    throw new ApiError(502, "SPOTIFY_ERROR", `Spotify returned ${err.status} while reading the playlist.`, err.body);
  }
  throw err;
}

export function releaseYear(date: string): number {
  const y = Number.parseInt(date.slice(0, 4), 10);
  return Number.isFinite(y) ? y : 0;
}

const PLAYLIST_FIELDS = "id,name,images,owner(display_name),items(total),tracks(total)";
const TRACK_FIELDS =
  "id,uri,name,type,duration_ms,is_playable,artists(name),album(name,release_date,release_date_precision,album_type,images)";
const ITEM_FIELDS = `next,total,items(is_local,item(${TRACK_FIELDS}),track(${TRACK_FIELDS}))`;
const PAGE_SIZE = 50;

export async function fetchPlaylist(playlistId: string): Promise<PlaylistSummary> {
  let meta: SpotifyPlaylistMeta;
  try {
    meta = await spotifyFetch<SpotifyPlaylistMeta>(`/playlists/${playlistId}`, {
      query: { fields: PLAYLIST_FIELDS },
    });
  } catch (err) {
    mapPlaylistError(err, playlistId);
  }

  const items: SpotifyPlaylistItem[] = [];
  let offset = 0;
  for (;;) {
    let page: SpotifyPage<SpotifyPlaylistItem>;
    try {
      page = await spotifyFetch<SpotifyPage<SpotifyPlaylistItem>>(`/playlists/${playlistId}/items`, {
        query: { limit: PAGE_SIZE, offset, fields: ITEM_FIELDS, additional_types: "track,episode" },
      });
    } catch (err) {
      mapPlaylistError(err, playlistId);
    }
    items.push(...page.items);
    offset += page.items.length;
    if (!page.next || page.items.length === 0) break;
  }

  const { playable, skipped } = filterTracks(items);
  if (playable.length === 0) {
    throw new ApiError(422, "PLAYLIST_EMPTY", "This playlist has no playable tracks.", skipped);
  }

  return {
    id: meta.id,
    name: meta.name,
    owner: meta.owner?.display_name ?? "unknown",
    imageUrl: pickImage(meta.images ?? []),
    total: meta.items?.total ?? meta.tracks?.total ?? items.length,
    playable,
    skipped,
  };
}

function pickImage(images: SpotifyImage[]): string | undefined {
  if (images.length === 0) return undefined;
  const sorted = [...images].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  return (sorted.find((i) => (i.width ?? 0) <= 640) ?? sorted[sorted.length - 1]).url;
}

export function filterTracks(items: SpotifyPlaylistItem[]): { playable: PlaylistTrack[]; skipped: SkipReason[] } {
  const counts = new Map<SkipReason["reason"], number>();
  const bump = (r: SkipReason["reason"]) => counts.set(r, (counts.get(r) ?? 0) + 1);
  const seen = new Set<string>();
  const playable: PlaylistTrack[] = [];

  for (const item of items) {
    const t = item.item ?? item.track;
    if (!t || !t.id) {
      bump("unavailable");
      continue;
    }
    if (item.is_local) {
      bump("local_file");
      continue;
    }
    if (t.type !== "track") {
      bump("episode");
      continue;
    }
    if (t.is_playable === false) {
      bump("unavailable");
      continue;
    }
    if (t.duration_ms < config.MIN_TRACK_DURATION_MS) {
      bump("too_short");
      continue;
    }
    if (seen.has(t.id)) {
      bump("duplicate");
      continue;
    }
    seen.add(t.id);

    const albumType = (["album", "single", "compilation"] as const).includes(
      t.album.album_type as "album" | "single" | "compilation",
    )
      ? (t.album.album_type as PlaylistTrack["albumType"])
      : "album";

    playable.push({
      trackId: t.id,
      uri: t.uri,
      title: t.name,
      artists: t.artists.map((a) => a.name),
      album: t.album.name,
      albumType,
      spotifyReleaseDate: t.album.release_date,
      spotifyReleaseYear: releaseYear(t.album.release_date),
      durationMs: t.duration_ms,
      coverUrl: pickImage(t.album.images ?? []),
    });
  }

  const skipped: SkipReason[] = [...counts.entries()].map(([reason, count]) => ({ reason, count }));
  return { playable, skipped };
}
