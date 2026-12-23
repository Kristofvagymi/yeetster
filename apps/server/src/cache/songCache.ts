import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import type { Confidence, SongRecord, StartSource, YearSource } from "@yeetster/shared";

export const CSV_COLUMNS = [
  "track_id",
  "title",
  "artists",
  "album",
  "duration_ms",
  "spotify_release_date",
  "year",
  "year_confidence",
  "year_source",
  "start_ms",
  "start_source",
  "notes",
  "updated_at",
  // Appended last so older files (and spreadsheets built on them) keep their column positions.
  "cover_url",
] as const;

type CsvRow = Record<(typeof CSV_COLUMNS)[number], string>;

const CONFIDENCES: readonly Confidence[] = ["high", "medium", "low"];
const YEAR_SOURCES: readonly YearSource[] = ["claude", "claude_web", "manual", "spotify_fallback"];
const START_SOURCES: readonly StartSource[] = ["claude", "heuristic", "manual"];

const ARTIST_SEPARATOR = "; ";

export function recordToRow(r: SongRecord): CsvRow {
  return {
    track_id: r.trackId,
    title: r.title,
    artists: r.artists.join(ARTIST_SEPARATOR),
    album: r.album,
    duration_ms: String(r.durationMs),
    spotify_release_date: r.spotifyReleaseDate,
    year: String(r.year),
    year_confidence: r.yearConfidence,
    year_source: r.yearSource,
    start_ms: String(r.startMs),
    start_source: r.startSource,
    notes: r.notes,
    updated_at: r.updatedAt,
    cover_url: r.coverUrl ?? "",
  };
}

function oneOf<T extends string>(value: string, allowed: readonly T[]): T | null {
  return (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

/** Returns null (and the reason) when a row is not usable, so a hand-edited file never crashes the server. */
export function rowToRecord(row: Partial<CsvRow>): { record: SongRecord } | { error: string } {
  const trackId = row.track_id?.trim();
  if (!trackId) return { error: "missing track_id" };
  const year = Number.parseInt(row.year ?? "", 10);
  if (!Number.isFinite(year)) return { error: `invalid year "${row.year}"` };
  const startMs = Number.parseInt(row.start_ms ?? "", 10);
  const durationMs = Number.parseInt(row.duration_ms ?? "", 10);
  const yearConfidence = oneOf(row.year_confidence ?? "", CONFIDENCES) ?? "medium";
  const yearSource = oneOf(row.year_source ?? "", YEAR_SOURCES);
  if (!yearSource) return { error: `invalid year_source "${row.year_source}"` };
  const startSource = oneOf(row.start_source ?? "", START_SOURCES) ?? "heuristic";
  const coverUrl = row.cover_url?.trim();

  return {
    record: {
      trackId,
      title: row.title ?? "",
      artists: (row.artists ?? "")
        .split(ARTIST_SEPARATOR)
        .map((a) => a.trim())
        .filter(Boolean),
      album: row.album ?? "",
      durationMs: Number.isFinite(durationMs) ? durationMs : 0,
      spotifyReleaseDate: row.spotify_release_date ?? "",
      year,
      yearConfidence,
      yearSource,
      startMs: Number.isFinite(startMs) ? Math.max(0, startMs) : 0,
      startSource,
      notes: row.notes ?? "",
      updatedAt: row.updated_at || new Date(0).toISOString(),
      ...(coverUrl ? { coverUrl } : {}),
    },
  };
}

export function serializeRecords(records: Iterable<SongRecord>): string {
  return stringify([...records].map(recordToRow), { header: true, columns: [...CSV_COLUMNS] });
}

export function parseRecords(csv: string, onBadRow?: (line: number, error: string) => void): SongRecord[] {
  if (!csv.trim()) return [];
  const rows = parse(csv, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    relax_column_count: true,
    trim: false,
  }) as Partial<CsvRow>[];
  const out: SongRecord[] = [];
  rows.forEach((row, i) => {
    const res = rowToRecord(row);
    if ("record" in res) out.push(res.record);
    else onBadRow?.(i + 2, res.error);
  });
  return out;
}

export class SongCache {
  private readonly songs = new Map<string, SongRecord>();
  private writeTimer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor(private readonly filePath: string, private readonly writeDelayMs = 250) {}

  load(): void {
    let csv = "";
    try {
      csv = fs.readFileSync(this.filePath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      throw err;
    }
    for (const rec of parseRecords(csv, (line, error) =>
      console.warn(`songs.csv line ${line} skipped: ${error}`),
    )) {
      this.songs.set(rec.trackId, rec);
    }
  }

  get size(): number {
    return this.songs.size;
  }

  get(trackId: string): SongRecord | undefined {
    return this.songs.get(trackId);
  }

  has(trackId: string): boolean {
    return this.songs.has(trackId);
  }

  all(): SongRecord[] {
    return [...this.songs.values()];
  }

  /**
   * Writes an enrichment result. Manual values are never overwritten by automatic enrichment;
   * a manual year survives even if only the start is being refreshed and vice versa.
   */
  upsertFromEnrichment(next: SongRecord): SongRecord {
    const existing = this.songs.get(next.trackId);
    let merged = next;
    if (existing) {
      merged = {
        ...next,
        ...(existing.yearSource === "manual"
          ? { year: existing.year, yearSource: "manual", yearConfidence: "high" }
          : {}),
        ...(existing.startSource === "manual" ? { startMs: existing.startMs, startSource: "manual" } : {}),
        // Re-enriching from the library (no playlist, so no cover) must not drop the cover the row had.
        ...(!next.coverUrl && existing.coverUrl ? { coverUrl: existing.coverUrl } : {}),
      };
    }
    this.songs.set(merged.trackId, merged);
    this.scheduleWrite();
    return merged;
  }

  /**
   * Remembers the album covers of already-cached songs seen in a freshly loaded playlist, so a
   * Yeetbox game can show them. Not an edit: `updated_at` is left alone. Returns how many rows changed.
   */
  backfillCovers(tracks: Iterable<{ trackId: string; coverUrl?: string }>): number {
    let changed = 0;
    for (const t of tracks) {
      const existing = this.songs.get(t.trackId);
      if (!existing || !t.coverUrl || existing.coverUrl === t.coverUrl) continue;
      this.songs.set(t.trackId, { ...existing, coverUrl: t.coverUrl });
      changed += 1;
    }
    if (changed > 0) this.scheduleWrite();
    return changed;
  }

  override(trackId: string, patch: { year?: number; startMs?: number }): SongRecord | undefined {
    const existing = this.songs.get(trackId);
    if (!existing) return undefined;
    const updated: SongRecord = {
      ...existing,
      ...(patch.year !== undefined ? { year: patch.year, yearSource: "manual", yearConfidence: "high" } : {}),
      ...(patch.startMs !== undefined ? { startMs: Math.max(0, Math.floor(patch.startMs)), startSource: "manual" } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.songs.set(trackId, updated);
    this.scheduleWrite();
    return updated;
  }

  private scheduleWrite(): void {
    this.dirty = true;
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      this.flush();
    }, this.writeDelayMs);
  }

  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, serializeRecords(this.songs.values()), "utf8");
    fs.renameSync(tmp, this.filePath);
  }
}
