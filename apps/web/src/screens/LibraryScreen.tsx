import type { EnrichmentJob, SongRecord } from "@yeetster/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../api/client";
import { Badge, Button, ErrorText, Input, Spinner } from "../components/ui";

const SOURCE_TONE = { claude: "neutral", claude_web: "info", manual: "success", spotify_fallback: "warning" } as const;
const SOURCE_LABEL = { claude: "Claude", claude_web: "Claude + web", manual: "manual", spotify_fallback: "unverified" } as const;

export function LibraryScreen({
  onBack,
  onSongUpdated,
  notify,
}: {
  onBack: () => void;
  onSongUpdated: (record: SongRecord) => void;
  notify: (message: string, tone?: "info" | "error" | "success", ttlMs?: number) => void;
}) {
  const [songs, setSongs] = useState<SongRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<"all" | SongRecord["yearSource"]>("all");
  const [job, setJob] = useState<EnrichmentJob | null>(null);
  const pollRef = useRef<number | null>(null);

  const load = async () => {
    try {
      setSongs(await api.listSongs());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  useEffect(() => {
    void load();
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  const filtered = useMemo(() => {
    if (!songs) return [];
    const q = query.trim().toLowerCase();
    return songs.filter(
      (s) =>
        (source === "all" || s.yearSource === source) &&
        (!q || s.title.toLowerCase().includes(q) || s.artists.join(" ").toLowerCase().includes(q) || s.album.toLowerCase().includes(q)),
    );
  }, [songs, query, source]);

  const unverified = useMemo(() => (songs ?? []).filter((s) => s.yearSource === "spotify_fallback"), [songs]);

  const save = async (trackId: string, patch: { year?: number; startMs?: number }) => {
    try {
      const updated = await api.overrideSong(trackId, patch);
      setSongs((all) => all?.map((s) => (s.trackId === trackId ? updated : s)) ?? null);
      onSongUpdated(updated);
      notify("Saved.", "success", 1500);
    } catch (err) {
      notify(errorMessage(err), "error");
    }
  };

  const reenrich = async () => {
    if (unverified.length === 0) return;
    try {
      const { job: started } = await api.reenrich(unverified.map((s) => s.trackId));
      setJob(started);
      pollRef.current = window.setInterval(async () => {
        try {
          const j = await api.getJob(started.id);
          setJob(j);
          if (j.status !== "running") {
            if (pollRef.current) window.clearInterval(pollRef.current);
            pollRef.current = null;
            await load();
            notify(j.status === "failed" ? (j.error ?? "Re-enrichment failed.") : "Re-enrichment finished.", j.status === "failed" ? "error" : "success");
          }
        } catch (err) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          pollRef.current = null;
          notify(errorMessage(err), "error");
        }
      }, 1000);
    } catch (err) {
      notify(errorMessage(err), "error");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" onClick={onBack}>
          ← Back
        </Button>
        <h2 className="text-2xl font-black">Song library</h2>
        <span className="text-sm text-neutral-400">{songs ? `${songs.length} songs` : ""}</span>
        <div className="ml-auto flex items-center gap-2">
          <Button onClick={reenrich} disabled={unverified.length === 0 || job?.status === "running"}>
            {job?.status === "running" ? (
              <>
                <Spinner /> {job.pass1Done + job.pass2Done} / {job.total - job.cached + job.pass2Total}
              </>
            ) : (
              `Re-check ${unverified.length} unverified`
            )}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input placeholder="Search title, artist, album" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-xs" />
        <select
          value={source}
          onChange={(e) => setSource(e.target.value as typeof source)}
          className="rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm"
        >
          <option value="all">All sources</option>
          <option value="claude">Claude</option>
          <option value="claude_web">Claude + web search</option>
          <option value="manual">Manual</option>
          <option value="spotify_fallback">Unverified</option>
        </select>
      </div>

      <ErrorText>{error}</ErrorText>

      {!songs ? (
        <div className="flex items-center gap-2 text-neutral-400">
          <Spinner /> Loading...
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-neutral-400">{songs.length === 0 ? "No songs yet - load a playlist to fill the library." : "No songs match."}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-white/10">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-white/[0.04] text-left text-xs uppercase tracking-wider text-neutral-400">
              <tr>
                <th className="px-3 py-2">Song</th>
                <th className="px-3 py-2">Year</th>
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2">Start (s)</th>
                <th className="px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <Row key={s.trackId} song={s} onSave={(patch) => save(s.trackId, patch)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Row({ song, onSave }: { song: SongRecord; onSave: (patch: { year?: number; startMs?: number }) => void }) {
  const [year, setYear] = useState(String(song.year));
  const [start, setStart] = useState(String(Math.round(song.startMs / 1000)));
  useEffect(() => setYear(String(song.year)), [song.year]);
  useEffect(() => setStart(String(Math.round(song.startMs / 1000))), [song.startMs]);

  const commitYear = () => {
    const y = Number.parseInt(year, 10);
    if (Number.isInteger(y) && y !== song.year && y >= 1900 && y <= new Date().getFullYear()) onSave({ year: y });
    else setYear(String(song.year));
  };
  const commitStart = () => {
    const sec = Number.parseInt(start, 10);
    const ms = sec * 1000;
    if (Number.isInteger(sec) && sec >= 0 && ms !== song.startMs && (song.durationMs === 0 || ms < song.durationMs)) onSave({ startMs: ms });
    else setStart(String(Math.round(song.startMs / 1000)));
  };

  return (
    <tr className="border-t border-white/5 hover:bg-white/[0.03]">
      <td className="px-3 py-2">
        <div className="font-semibold">{song.title}</div>
        <div className="text-xs text-neutral-400">
          {song.artists.join(", ")} <span className="text-neutral-600">- {song.album}</span>
          <span className="text-neutral-600"> - Spotify says {song.spotifyReleaseDate}</span>
        </div>
      </td>
      <td className="px-3 py-2">
        <Input
          type="number"
          value={year}
          onChange={(e) => setYear(e.target.value)}
          onBlur={commitYear}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="w-24 font-bold tabular-nums"
        />
      </td>
      <td className="px-3 py-2">
        <Badge tone={SOURCE_TONE[song.yearSource]}>{SOURCE_LABEL[song.yearSource]}</Badge>
        {song.yearSource !== "manual" && <div className="mt-1 text-[11px] text-neutral-500">{song.yearConfidence} confidence</div>}
      </td>
      <td className="px-3 py-2">
        <Input
          type="number"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          onBlur={commitStart}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="w-20 tabular-nums"
        />
        <div className="mt-1 text-[11px] text-neutral-500">{song.startSource}</div>
      </td>
      <td className="max-w-xs px-3 py-2 text-xs text-neutral-400">
        <span className="line-clamp-2" title={song.notes}>
          {song.notes}
        </span>
      </td>
    </tr>
  );
}
