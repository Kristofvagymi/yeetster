import type { EnrichmentJob, LibraryDeck, PlaylistSummary, Song } from "@yeetster/shared";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../api/client";
import { Badge, Button, ErrorText, Input, Panel, Spinner } from "../components/ui";
import { YEETBOX_NAME } from "../songSource";

type Stage = "idle" | "loading" | "loaded" | "enriching" | "fetching" | "ready";

const SKIP_LABEL: Record<string, string> = {
  local_file: "local files",
  episode: "podcast episodes",
  unavailable: "unavailable tracks",
  too_short: "tracks under 45 s",
  duplicate: "duplicates",
};

export function PlaylistScreen({
  initialPlaylist,
  onReady,
  onYeetboxReady,
}: {
  initialPlaylist: PlaylistSummary | null;
  onReady: (playlist: PlaylistSummary, songs: Song[]) => void;
  onYeetboxReady: (deck: LibraryDeck) => void;
}) {
  const [input, setInput] = useState("");
  const [stage, setStage] = useState<Stage>(initialPlaylist ? "loaded" : "idle");
  const [playlist, setPlaylist] = useState<PlaylistSummary | null>(initialPlaylist);
  const [job, setJob] = useState<EnrichmentJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (pollRef.current) window.clearInterval(pollRef.current);
  }, []);

  const load = async () => {
    setError(null);
    setStage("loading");
    try {
      const { playlistId } = await api.resolvePlaylist(input);
      const summary = await api.getPlaylist(playlistId);
      setPlaylist(summary);
      setJob(null);
      setStage("loaded");
    } catch (err) {
      setError(errorMessage(err));
      setStage(playlist ? "loaded" : "idle");
    }
  };

  const finish = async (summary: PlaylistSummary) => {
    setStage("fetching");
    try {
      const songs = await api.getSongs(summary.id);
      setStage("ready");
      onReady(summary, songs);
    } catch (err) {
      setError(errorMessage(err));
      setStage("loaded");
    }
  };

  const prepare = async () => {
    if (!playlist) return;
    setError(null);
    setStage("enriching");
    try {
      const { job: started } = await api.startEnrichment(playlist.id);
      setJob(started);
      if (started.status !== "running") {
        await finish(playlist);
        return;
      }
      pollRef.current = window.setInterval(async () => {
        try {
          const j = await api.getJob(started.id);
          setJob(j);
          if (j.status !== "running") {
            if (pollRef.current) window.clearInterval(pollRef.current);
            pollRef.current = null;
            if (j.status === "failed") setError(j.error ?? "Song preparation failed.");
            await finish(playlist);
          }
        } catch (err) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          pollRef.current = null;
          setError(errorMessage(err));
          setStage("loaded");
        }
      }, 1000);
    } catch (err) {
      setError(errorMessage(err));
      setStage("loaded");
    }
  };

  const busy = stage === "loading" || stage === "enriching" || stage === "fetching";

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h2 className="text-3xl font-black">Pick a playlist</h2>
        <p className="mt-1 text-sm text-neutral-400">
          Paste a link to any playlist you or another user created. Spotify's own editorial playlists (Today's Top Hits, This Is...)
          cannot be read by this app - copy their tracks into a playlist of your own first.
        </p>
      </div>

      <Panel>
        <form
          className="flex flex-col gap-3 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <Input
            placeholder="https://open.spotify.com/playlist/..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={busy}
            autoFocus
          />
          <Button variant="primary" type="submit" disabled={busy || !input.trim()} className="sm:w-40">
            {stage === "loading" ? <Spinner /> : "Load playlist"}
          </Button>
        </form>
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>
      </Panel>

      {playlist && (
        <Panel className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            {playlist.imageUrl ? (
              <img src={playlist.imageUrl} alt="" className="h-20 w-20 rounded-lg object-cover" />
            ) : (
              <div className="h-20 w-20 rounded-lg bg-neutral-800" />
            )}
            <div className="min-w-0">
              <div className="truncate text-xl font-bold">{playlist.name}</div>
              <div className="text-sm text-neutral-400">by {playlist.owner}</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <Badge tone="success">{playlist.playable.length} playable songs</Badge>
                {playlist.skipped.map((s) => (
                  <Badge key={s.reason} tone="neutral">
                    {s.count} {SKIP_LABEL[s.reason] ?? s.reason} skipped
                  </Badge>
                ))}
              </div>
            </div>
          </div>

          {job && <JobProgress job={job} />}

          <div className="flex items-center gap-3">
            <Button variant="primary" size="lg" onClick={prepare} disabled={busy}>
              {stage === "enriching" || stage === "fetching" ? (
                <>
                  <Spinner /> Preparing songs...
                </>
              ) : (
                "Prepare songs & continue"
              )}
            </Button>
            <p className="text-xs text-neutral-500">
              New songs are looked up once (release year + a good start point) and remembered in the song library.
            </p>
          </div>
        </Panel>
      )}

      <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-widest text-neutral-500">
        <div className="h-px flex-1 bg-white/10" />
        or
        <div className="h-px flex-1 bg-white/10" />
      </div>

      <YeetboxPanel disabled={busy} onReady={onYeetboxReady} />
    </div>
  );
}

/** Yeetbox: play the whole song library, shuffled, without loading a playlist. */
function YeetboxPanel({ disabled, onReady }: { disabled: boolean; onReady: (deck: LibraryDeck) => void }) {
  const [deck, setDeck] = useState<LibraryDeck | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api.getLibraryDeck().then(
      (d) => alive && setDeck(d),
      (err) => alive && setError(errorMessage(err)),
    );
    return () => {
      alive = false;
    };
  }, []);

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      // Re-read: a library re-check may have finished since the counts above were loaded.
      const fresh = await api.getLibraryDeck();
      setDeck(fresh);
      if (fresh.songs.length > 0) {
        onReady(fresh);
        return;
      }
    } catch (err) {
      setError(errorMessage(err));
    }
    setStarting(false);
  };

  const empty = deck !== null && deck.songs.length === 0;

  return (
    <Panel className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-500 via-violet-600 to-sky-500 text-4xl shadow-lg">
            📻
          </div>
          <div className="min-w-0">
            <div className="text-xl font-bold">{YEETBOX_NAME}</div>
            <div className="text-sm text-neutral-400">Shuffle every song in your library - no playlist needed.</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {deck === null ? (
                !error && <Spinner />
              ) : (
                <>
                  <Badge tone="success">{deck.songs.length} songs</Badge>
                  {deck.unverified > 0 && <Badge tone="neutral">{deck.unverified} with unverified years left out</Badge>}
                </>
              )}
            </div>
          </div>
        </div>
        <Button variant="primary" size="lg" onClick={start} disabled={disabled || starting || !deck || empty} className="sm:w-48">
          {starting ? <Spinner /> : `Play ${YEETBOX_NAME}`}
        </Button>
      </div>
      {empty && (
        <p className="text-xs text-neutral-500">
          {deck.unverified > 0
            ? "Every song in the library has an unverified year. Re-check them in the Song library first."
            : "The library is empty. Load a playlist once and its songs land here for good."}
        </p>
      )}
      <ErrorText>{error}</ErrorText>
    </Panel>
  );
}

function JobProgress({ job }: { job: EnrichmentJob }) {
  const pass1Total = Math.max(0, job.total - job.cached);
  const pass1Pct = pass1Total === 0 ? 100 : Math.round((job.pass1Done / pass1Total) * 100);
  const pass2Pct = job.pass2Total === 0 ? 100 : Math.round((job.pass2Done / job.pass2Total) * 100);
  const cachedPct = job.total === 0 ? 0 : Math.round((job.cached / job.total) * 100);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-black/20 p-3 text-sm">
      <Row label={`Already known: ${job.cached} of ${job.total}`} pct={cachedPct} muted />
      <Row label={`Looking up years: ${job.pass1Done} / ${pass1Total}`} pct={pass1Pct} />
      {job.pass1Done >= pass1Total && (
        <Row label={`Verifying uncertain songs with web search: ${job.pass2Done} / ${job.pass2Total}`} pct={pass2Pct} />
      )}
      {job.failed > 0 && <p className="text-xs text-amber-300">{job.failed} songs could not be looked up and will use Spotify's album year.</p>}
      {job.status === "failed" && <p className="text-xs text-rose-300">{job.error}</p>}
      {(job.usage.inputTokens > 0 || job.usage.webSearches > 0) && (
        <p className="text-[11px] text-neutral-500">
          Claude usage: {formatTokens(job.usage.inputTokens)} in
          {job.usage.cacheReadInputTokens > 0 ? ` (${formatTokens(job.usage.cacheReadInputTokens)} from cache)` : ""} /{" "}
          {formatTokens(job.usage.outputTokens)} out, {job.usage.webSearches} web
          {job.usage.webSearches === 1 ? " search" : " searches"} - roughly ${job.usage.estimatedUsd.toFixed(2)} ({job.models.pass1}
          {job.models.pass2 !== job.models.pass1 ? ` / ${job.models.pass2}` : ""})
        </p>
      )}
    </div>
  );
}

function Row({ label, pct, muted = false }: { label: string; pct: number; muted?: boolean }) {
  return (
    <div>
      <div className={`mb-1 flex justify-between text-xs ${muted ? "text-neutral-500" : "text-neutral-300"}`}>
        <span>{label}</span>
        <span className="tabular-nums">{pct}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full transition-all ${muted ? "bg-neutral-600" : "bg-emerald-400"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function formatTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}
