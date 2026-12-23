import { useState } from "react";
import { Badge, Button, Input, Panel, Switch } from "../components/ui";
import {
  DEFAULT_TARGET_CARDS,
  MAX_TEAMS,
  MIN_TEAMS,
  TEAM_COLORS,
  isDeckTight,
  maxReachableTarget,
  minimumDeckSize,
} from "../game/rules";
import type { GameConfig, TeamDraft } from "../game/types";
import { type SongSource, sourceName } from "../songSource";

const DEFAULT_TEAMS: TeamDraft[] = [
  { name: "Team 1", color: TEAM_COLORS[0] },
  { name: "Team 2", color: TEAM_COLORS[1] },
];
const MIN_TARGET = 2;
const MAX_TARGET = 30;

function parseTarget(text: string): number | null {
  const n = Number.parseInt(text, 10);
  return Number.isInteger(n) && n >= MIN_TARGET && n <= MAX_TARGET ? n : null;
}

export function TeamSetupScreen({
  source,
  songCount,
  unverifiedCount,
  lastTeams,
  onStart,
  onChangeSongs,
}: {
  source: SongSource;
  songCount: number;
  unverifiedCount: number;
  lastTeams: TeamDraft[];
  onStart: (teams: TeamDraft[], config: GameConfig) => void;
  onChangeSongs: () => void;
}) {
  const [teams, setTeams] = useState<TeamDraft[]>(lastTeams.length > 0 ? lastTeams : DEFAULT_TEAMS);
  // Start from a target this playlist can actually support, so small playlists do not open with a warning.
  const [targetText, setTargetText] = useState(() =>
    String(Math.max(MIN_TARGET, Math.min(DEFAULT_TARGET_CARDS, maxReachableTarget(songCount, teams.length)))),
  );
  const [lastValidTarget, setLastValidTarget] = useState(() => parseTarget(targetText) ?? DEFAULT_TARGET_CARDS);
  const [rerolls, setRerolls] = useState<number | null>(null);
  const [autoplayNext, setAutoplayNext] = useState(false);

  const target = parseTarget(targetText);
  const minDeck = minimumDeckSize(teams.length);
  const tooFew = songCount < minDeck;
  const maxReachable = maxReachableTarget(songCount, teams.length);
  const unreachable = !tooFew && target !== null && target > maxReachable;
  const tight = !tooFew && !unreachable && target !== null && isDeckTight(songCount, teams.length, target);

  const setTarget = (n: number) => {
    const clamped = Math.min(MAX_TARGET, Math.max(MIN_TARGET, n));
    setTargetText(String(clamped));
    setLastValidTarget(clamped);
  };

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
            Playing <b className="text-neutral-200">{sourceName(source)}</b> - {songCount} songs
            {source.kind === "yeetbox" && " from your library, shuffled"}
            {unverifiedCount > 0 && <> ({unverifiedCount} with unverified years)</>}.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onChangeSongs}>
          Change songs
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
            <span className="block text-xs text-neutral-400">
              First team with this many cards in its timeline wins. The start card counts.
              {!tooFew && (
                <>
                  {" "}
                  With {songCount} songs and {teams.length} team{teams.length === 1 ? "" : "s"}, at most <b className="text-neutral-200">{maxReachable}</b> is reachable.
                </>
              )}
            </span>
          </span>
          <Input
            type="number"
            inputMode="numeric"
            min={MIN_TARGET}
            max={MAX_TARGET}
            value={targetText}
            onChange={(e) => {
              setTargetText(e.target.value);
              const n = parseTarget(e.target.value);
              if (n !== null) setLastValidTarget(n);
            }}
            onBlur={() => {
              if (target === null) setTargetText(String(lastValidTarget));
            }}
            aria-invalid={target === null}
            className={`w-24 text-center text-lg font-bold ${target === null ? "border-rose-500" : ""}`}
          />
        </label>
        {tooFew && (
          <Badge tone="danger" className="self-start">
            Need at least {minDeck} songs for {teams.length} team{teams.length === 1 ? "" : "s"} -{" "}
            {source.kind === "yeetbox" ? "load a playlist to grow the library." : "choose a bigger playlist."}
          </Badge>
        )}
        {unreachable && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="warning">
              Nobody can collect {target} cards from {songCount} songs - the game would end when the deck runs out (most cards wins).
            </Badge>
            <Button size="sm" onClick={() => setTarget(maxReachable)}>
              Use {maxReachable}
            </Button>
          </div>
        )}
        {tight && (
          <Badge tone="info" className="self-start">
            Reachable, but only with mostly right answers - if guesses go badly the deck runs out first and most cards wins.
          </Badge>
        )}
        <label className="flex items-center justify-between gap-4 border-t border-white/10 pt-3">
          <span>
            <span className="font-semibold">Rerolls per team</span>
            <span className="block text-xs text-neutral-400">
              A team may swap its mystery song for a new one and keep its turn - handy when a song came up last game.
            </span>
          </span>
          <select
            value={rerolls === null ? "unlimited" : String(rerolls)}
            onChange={(e) => setRerolls(e.target.value === "unlimited" ? null : Number(e.target.value))}
            className="rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm font-semibold"
            aria-label="Rerolls per team"
          >
            <option value="unlimited">Unlimited</option>
            <option value="0">None</option>
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3">3</option>
            <option value="5">5</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-4 border-t border-white/10 pt-3">
          <span>
            <span className="font-semibold">Autoplay next song</span>
            <span className="block text-xs text-neutral-400">
              "Next team" fades the song out and starts the next team's mystery song by itself. Off: the music stops and the next team presses Play.
            </span>
          </span>
          <Switch checked={autoplayNext} onChange={setAutoplayNext} aria-label="Autoplay next song" />
        </label>
      </Panel>

      <Button
        variant="primary"
        size="lg"
        disabled={tooFew || target === null}
        onClick={() => target !== null && onStart(teams, { targetCards: target, rerollsPerTeam: rerolls, autoplayNext })}
        className="self-start"
      >
        Start game
      </Button>
    </div>
  );
}
