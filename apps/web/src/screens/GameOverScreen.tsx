import { motion } from "motion/react";
import { FixedCard } from "../components/Card";
import { Button, Panel } from "../components/ui";
import { rankTeams } from "../game/rules";
import type { GameState } from "../game/types";

export function GameOverScreen({
  state,
  onPlayAgain,
  onChangeSongs,
}: {
  state: GameState;
  onPlayAgain: () => void;
  onChangeSongs: () => void;
}) {
  const ranking = rankTeams(state.teams);
  const winner = state.winnerTeamId ? state.teams.find((t) => t.id === state.winnerTeamId) : null;
  const medal = ["🥇", "🥈", "🥉"];

  return (
    <div className="flex flex-col gap-6">
      <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-center">
        <div className="text-6xl">{winner ? "🏆" : state.endedEarly ? "🏁" : "🎶"}</div>
        <h2 className="mt-2 text-4xl font-black">
          {winner ? (
            <>
              <span style={{ color: winner.color }}>{winner.name}</span> wins!
            </>
          ) : state.endedEarly ? (
            "Game over"
          ) : (
            "The deck is empty"
          )}
        </h2>
        <p className="mt-1 text-neutral-400">
          {winner
            ? state.tiebreakerRound > 0
              ? `Won the sudden-death tiebreaker after ${state.tiebreakerRound} round${state.tiebreakerRound === 1 ? "" : "s"} with ${winner.timeline.length} cards.`
              : `First to ${state.config.targetCards} cards.`
            : state.endedEarly
              ? "The game was ended early - standings by cards collected so far."
              : "The deck ran out - final standings by cards collected."}
        </p>
      </motion.div>

      <Panel className="mx-auto w-full max-w-xl">
        <ol className="flex flex-col gap-2">
          {ranking.map(({ team, rank, cards }) => (
            <li key={team.id} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2">
              <span className="w-8 text-center text-xl">{medal[rank - 1] ?? `${rank}.`}</span>
              <span className="h-3 w-3 rounded-full" style={{ background: team.color }} />
              <span className="font-bold">{team.name}</span>
              <span className="ml-auto text-sm text-neutral-300 tabular-nums">
                {cards} card{cards === 1 ? "" : "s"}
              </span>
            </li>
          ))}
        </ol>
      </Panel>

      <div className="flex justify-center gap-3">
        <Button variant="primary" size="lg" onClick={onPlayAgain}>
          Play again with the same songs
        </Button>
        <Button size="lg" onClick={onChangeSongs}>
          Change songs
        </Button>
      </div>

      <div className="flex flex-col gap-3">
        {state.teams.map((team) => (
          <section key={team.id} className="rounded-2xl border border-white/10 bg-white/[0.02] p-3">
            <header className="mb-2 flex items-center gap-2 text-sm">
              <span className="h-3 w-3 rounded-full" style={{ background: team.color }} />
              <b>{team.name}</b>
              <span className="text-neutral-400">{team.timeline.length} cards</span>
            </header>
            <div className="scrollbar-thin flex gap-2 overflow-x-auto pb-2">
              {team.timeline.map((song) => (
                <FixedCard key={song.trackId} song={song} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
