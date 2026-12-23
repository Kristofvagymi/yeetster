import type {
  AccessTokenResponse,
  ApiErrorBody,
  ApiErrorCode,
  AuthStatus,
  EnrichmentJob,
  LibraryDeck,
  PlayRequest,
  PlaylistSummary,
  Song,
  SongOverrideRequest,
  SongRecord,
} from "@yeetster/shared";

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let body: unknown = undefined;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  if (!res.ok) {
    const err = (body as ApiErrorBody | undefined)?.error;
    throw new ApiClientError(res.status, err?.code ?? "INTERNAL", err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return body as T;
}

const json = (data: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(data) });

export const api = {
  authStatus: () => request<AuthStatus>("/auth/status"),
  authToken: () => request<AccessTokenResponse>("/auth/token"),
  logout: () => request<void>("/auth/logout", { method: "POST" }),

  resolvePlaylist: (input: string) =>
    request<{ playlistId: string }>(`/playlists/resolve?input=${encodeURIComponent(input)}`),
  getPlaylist: (id: string) => request<PlaylistSummary>(`/playlists/${encodeURIComponent(id)}`),
  startEnrichment: (id: string, force?: string[]) =>
    request<{ jobId: string; job: EnrichmentJob }>(`/playlists/${encodeURIComponent(id)}/enrich`, json({ force })),
  getJob: (jobId: string) => request<EnrichmentJob>(`/enrich/${encodeURIComponent(jobId)}`),
  getSongs: (playlistId: string) => request<Song[]>(`/playlists/${encodeURIComponent(playlistId)}/songs`),

  listSongs: () => request<SongRecord[]>("/songs"),
  getLibraryDeck: () => request<LibraryDeck>("/songs/deck"),
  overrideSong: (trackId: string, patch: SongOverrideRequest) =>
    request<SongRecord>(`/songs/${encodeURIComponent(trackId)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  reenrich: (trackIds: string[]) => request<{ jobId: string; job: EnrichmentJob }>("/songs/reenrich", json({ trackIds })),

  play: (req: PlayRequest) => request<void>("/player/play", { method: "PUT", body: JSON.stringify(req) }),
};

export const loginUrl = "/api/auth/login";

export function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}
