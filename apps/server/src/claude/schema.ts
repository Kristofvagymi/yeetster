import { z } from "zod";

export const Confidence = z.enum(["high", "medium", "low"]);

export const TrackEnrichment = z.object({
  track_id: z.string(),
  year: z.number().int().nullable(),
  year_confidence: Confidence,
  start_ms: z.number().int().nullable(),
  start_confidence: Confidence,
  notes: z.string(),
});
export type TrackEnrichment = z.infer<typeof TrackEnrichment>;

export const BatchEnrichment = z.object({
  results: z.array(TrackEnrichment),
});
export type BatchEnrichment = z.infer<typeof BatchEnrichment>;

/** The subset of PlaylistTrack that is sent to Claude. */
export interface PromptTrack {
  track_id: string;
  title: string;
  artists: string[];
  album: string;
  album_type: string;
  spotify_release_date: string;
  duration_ms: number;
}
