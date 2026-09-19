import type { PlaylistSummary } from "@yeetster/shared";
import { useState } from "react";
import { Badge, Button, Input, Panel } from "../components/ui";
import { DEFAULT_TARGET_CARDS, MAX_TEAMS, MIN_TEAMS, TEAM_COLORS, isDeckSmall, minimumDeckSize } from "../game/rules";
import type { TeamDraft } from "../game/types";

const DEFAULT_TEAMS: TeamDraft[] = [
  { name: "Team 1", color: TEAM_COLORS[0] },
  { name: "Team 2", color: TEAM_COLORS[1] },
];

export function TeamSetupScreen({
  playlist,
  songCount,
  unverifiedCount,
  lastTeams,
  onStart,
  onChangePlaylist,
}: {
  playlist: PlaylistSummary;
  songCount: number;
  unverifiedCount: number;
  lastTeams: TeamDraft[];
  onStart: (teams: TeamDraft[], targetCards: number) => void;
  onChangePlaylist: () => void;
}) {
  const [teams, setTeams] = useState<TeamDraft[]>(lastTeams.length > 0 ? lastTeams : DEFAULT_TEAMS);
  const [target, setTarget] = useState(DEFAULT_TARGET_CARDS);

  const minDeck = minimumDeckSize(teams.length);
  const tooFew = songCount < minDeck;
  const small = !tooFew && isDeckSmall(songCount, teams.length, target);

  const update = (i: number, patch: Partial<TeamDraft>) =>
    setTeams((t) => t.map((team, idx) => (idx === i ? { ...team, ...patch } : team)));
  const add = () =>
    setTeams((t) => (t.length >= MAX_TEAMS ? t : [...t, { name: `Team ${t.length + 1}`, color: TEAM_COLORS[t.length % TEAM_COLORS.length] }]));
  const remove = (i: number) => setTeams((t) => (t.length <= MIN_TEAMS ? t : t.filter((_, idx) => idx !== i)));

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black">Teams</h2>
          <p className="mt-1 text-sm text-neutral-400">
            Playing <b className="text-neutral-200">{playlist.name}</b> - {songCount} songs
            {unverifiedCount > 0 && <> ({unverifiedCount} with unverified years)</>}.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onChangePlaylist}>
          Change playlist
        </Button>
      </div>

      <Panel className="flex flex-col gap-3">
        {teams.map((team, i) => (
          <div key={i} className="flex items-center gap-3">
            <label className="relative h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-full ring-2 ring-white/20" style={{ background: team.color }} title="Team colour">
              <input
                type="color"
                value={team.color}
                onChange={(e) => update(i, { color: e.target.value })}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                aria-label={`Colour for ${team.name}`}
              />
            </label>
            <Input value={team.name} onChange={(e) => update(i, { name: e.target.value })} maxLength={24} aria-label={`Team ${i + 1} name`} />
            <Button variant="ghost" size="sm" onClick={() => remove(i)} disabled={teams.length <= MIN_TEAMS} aria-label="Remove team">
              ✕
            </Button>
          </div>
        ))}
        <div>
          <Button onClick={add} disabled={teams.length >= MAX_TEAMS}>
            + Add team
          </Button>
        </div>
      </Panel>

      <Panel className="flex flex-col gap-3">
        <label className="flex items-center justify-between gap-4">
          <span>
            <span className="font-semibold">Cards to win</span>
            <span className="block text-xs text-neutral-400">First team with this many cards in its timeline wins. The start card counts.</span>
          </span>
          <Input
            type="number"
            min={2}
            max={30}
            value={target}
            onChange={(e) => setTarget(Math.min(30, Math.max(2, Number(e.target.value) || DEFAULT_TARGET_CARDS)))}
            className="w-24 text-center text-lg font-bold"
          />
        </label>
        {tooFew && (
          <Badge tone="danger" className="self-start">
            Need at least {minDeck} songs for {teams.length} team{teams.length === 1 ? "" : "s"} - choose a bigger playlist.
          </Badge>
        )}
        {small && (
          <Badge tone="warning" className="self-start">
            This playlist is small - the deck may run out before anyone reaches {target} cards.
          </Badge>
        )}
      </Panel>

      <Button variant="primary" size="lg" disabled={tooFew} onClick={() => onStart(teams, target)} className="self-start">
        Start game
      </Button>
    </div>
  );
}
