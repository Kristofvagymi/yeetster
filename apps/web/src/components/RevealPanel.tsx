import { motion } from "motion/react";
import { useEffect, useState } from "react";
import type { RoundResolution } from "../game/rules";
import type { Stage, Team, Turn } from "../game/types";
import { Badge, Button, Input, Spinner } from "./ui";

const SOURCE_LABEL: Record<string, string> = {
  claude: "year from Claude",
  claude_web: "year verified via web search",
  manual: "year set manually",
  spotify_fallback: "unverified - Spotify album year",
};

export function RevealPanel({
  turn,
  team,
  teams,
  stage,
  targetCards,
  resolution,
  deckEmpty,
  savingYear,
  onOverrideYear,
  onNext,
}: {
  turn: Turn;
  team: Team;
  teams: Team[];
  stage: Stage;
  targetCards: number;
  resolution: RoundResolution;
  deckEmpty: boolean;
  savingYear: boolean;
  onOverrideYear: (year: number) => void;
  onNext: () => void;
}) {
  const { song, result } = turn;
  const [editing, setEditing] = useState(false);
  const [yearInput, setYearInput] = useState(String(song.year));

  useEffect(() => {
    setYearInput(String(song.year));
  }, [song.year]);

  const submitYear = () => {
    const y = Number.parseInt(yearInput, 10);
    if (!Number.isInteger(y) || y < 1900 || y > new Date().getFullYear()) return;
    if (y !== song.year) onOverrideYear(y);
    setEditing(false);
  };

  const correct = result === "correct";
  const nameOf = (id: string) => teams.find((t) => t.id === id)?.name ?? "?";

  // Headline, sub-line and button label describe what happens when "Next" is pressed.
  let headline = correct ? "Correct!" : "Wrong place";
  let subline: string | null = null;
  let button = "Next team";
  if (deckEmpty && resolution.kind === "continue") {
    button = "Final standings";
    subline = "That was the last song in the deck.";
  }
  if (resolution.kind === "win") {
    const winner = nameOf(resolution.winnerTeamId);
    headline = resolution.winnerTeamId === team.id ? `${team.name} wins!` : `${correct ? "Correct" : "Wrong place"} - ${winner} wins the game`;
    button = "See results";
  } else if (resolution.kind === "tiebreaker") {
    headline = `${correct ? "Correct!" : "Wrong place -"} it's a tie!`;
    subline = `${resolution.contenderIds.map(nameOf).join(" vs ")} go to a sudden-death tiebreaker${
      resolution.eliminatedIds.length ? `; ${resolution.eliminatedIds.map(nameOf).join(", ")} ${resolution.eliminatedIds.length === 1 ? "is" : "are"} out` : ""
    }.`;
    button = "Start tiebreaker";
  } else if (stage === "lastRound" && !resolution.roundOver) {
    const pending = teams
      .filter((t, i) => !t.eliminated && i > teams.findIndex((x) => x.id === team.id))
      .map((t) => t.name);
    if (correct && team.timeline.length >= targetCards) {
      headline = `${team.name} reached ${targetCards}!`;
    }
    subline = pending.length ? `${pending.join(" and ")} still get${pending.length === 1 ? "s" : ""} a last turn to catch up.` : null;
  } else if (stage === "tiebreaker" && !resolution.roundOver) {
    subline = "Tiebreaker - the round is played to the end, then whoever leads wins.";
  }

  return (
    <motion.div
      initial={{ y: 40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 300, damping: 26 }}
      className={`rounded-2xl border p-4 shadow-2xl backdrop-blur ${
        correct ? "border-emerald-400/50 bg-emerald-500/10" : "border-rose-500/50 bg-rose-500/10"
      }`}
      role="status"
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-center">
        {song.coverUrl ? (
          <img src={song.coverUrl} alt="" className="h-24 w-24 shrink-0 rounded-xl object-cover shadow-lg" />
        ) : (
          <div className="h-24 w-24 shrink-0 rounded-xl bg-neutral-800" />
        )}
        <div className="min-w-0 flex-1">
          <div className={`text-xs font-bold uppercase tracking-widest ${correct ? "text-emerald-300" : "text-rose-300"}`}>{headline}</div>
          {subline && <div className="text-xs text-neutral-300">{subline}</div>}
          <div className="truncate text-xl font-black">{song.title}</div>
          <div className="truncate text-sm text-neutral-300">
            {song.artists.join(", ")} <span className="text-neutral-500">- {song.album}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {editing ? (
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitYear();
                }}
              >
                <Input
                  type="number"
                  min={1900}
                  max={new Date().getFullYear()}
                  value={yearInput}
                  onChange={(e) => setYearInput(e.target.value)}
                  className="w-28 text-lg font-bold tabular-nums"
                  autoFocus
                />
                <Button variant="primary" size="sm" type="submit" disabled={savingYear}>
                  {savingYear ? <Spinner /> : "Save"}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              </form>
            ) : (
              <>
                <span className="text-3xl font-black tabular-nums">{song.year}</span>
                <Badge tone={song.yearSource === "spotify_fallback" ? "warning" : song.yearSource === "manual" ? "info" : "neutral"}>
                  {SOURCE_LABEL[song.yearSource] ?? song.yearSource}
                  {song.yearSource !== "manual" && song.yearConfidence !== "high" ? ` (${song.yearConfidence} confidence)` : ""}
                </Badge>
                <Button variant="ghost" size="sm" onClick={() => setEditing(true)} title="Correct the release year - saved permanently">
                  Wrong year? Fix it
                </Button>
              </>
            )}
          </div>
          {song.notes && (
            <p className="mt-1 truncate text-xs text-neutral-400" title={song.notes}>
              {song.notes}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-2">
          <Button variant={correct ? "success" : "primary"} size="lg" onClick={onNext} autoFocus={!editing}>
            {button}
          </Button>
        </div>
      </div>
    </motion.div>
  );
}
