/** The game mode that shuffles the whole song library instead of a playlist. */
export const YEETBOX_NAME = "Yeetbox";

/** Where the songs of the current game came from. */
export type SongSource = { kind: "playlist"; name: string } | { kind: "yeetbox" };

export function sourceName(source: SongSource): string {
  return source.kind === "yeetbox" ? YEETBOX_NAME : source.name;
}
