import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useEffect, useRef, useState, type Dispatch } from "react";
import { errorMessage } from "../api/client";
import { MysteryCard } from "../components/Card";
import { PlayerControls } from "../components/PlayerControls";
import { RevealPanel } from "../components/RevealPanel";
import { TiebreakerOverlay } from "../components/TiebreakerOverlay";
import { DraggableMystery, Timeline, parseGapId } from "../components/Timeline";
import { Badge, Button } from "../components/ui";
import type { GameAction } from "../game/reducer";
import { resolveAfterTurn } from "../game/rules";
import type { GameState, LogEntry } from "../game/types";
import type { PlayerApi } from "../spotify/usePlayer";

const REVEAL_FLIP_MS = 750;
const WRONG_CARD_LINGER_MS = 1400;

export function BoardScreen({
  state,
  dispatch,
  player,
  notify,
  onOverrideYear,
}: {
  state: GameState;
  dispatch: Dispatch<GameAction>;
  player: PlayerApi;
  notify: (message: string, tone?: "info" | "error" | "success") => void;
  onOverrideYear: (trackId: string, year: number) => Promise<void>;
}) {
  const team = state.teams[state.activeTeamIndex];
  const turn = state.turn;
  const phase = state.phase;
  const slotIndex = turn?.slotIndex ?? null;

  const [dragging, setDragging] = useState(false);
  const [hideWrongCard, setHideWrongCard] = useState(false);
  const [savingYear, setSavingYear] = useState(false);
  /** Set by "Next team" when autoplay is on; consumed by the effect that starts the new turn's song. */
  const autoplayPending = useRef(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  // Lock -> flip animation -> resolve.
  useEffect(() => {
    if (phase !== "locked") return;
    const t = window.setTimeout(() => dispatch({ type: "REVEAL_DONE" }), REVEAL_FLIP_MS);
    return () => window.clearTimeout(t);
  }, [phase, dispatch]);

  // A wrong card shakes for a moment, then leaves so the gap closes.
  useEffect(() => {
    setHideWrongCard(false);
    if (phase !== "revealed" || turn?.result !== "wrong") return;
    const t = window.setTimeout(() => setHideWrongCard(true), WRONG_CARD_LINGER_MS);
    return () => window.clearTimeout(t);
  }, [phase, turn?.result, turn?.song.trackId]);

  // Surface transient playback errors from the SDK.
  useEffect(() => {
    if (!player.lastError) return;
    notify(player.lastError.message, "error");
    player.clearError();
  }, [player, player.lastError, notify]);

  // Autoplay: once "Next team" has drawn the new song, fade from the old song into it.
  useEffect(() => {
    if (!autoplayPending.current || phase !== "listening" || !turn) return;
    autoplayPending.current = false;
    player.fadeTo(turn.song.uri, turn.song.startMs).catch((err: unknown) => notify(errorMessage(err), "error"));
  }, [phase, turn?.song.trackId]);

  const onDragEnd = (e: DragEndEvent) => {
    setDragging(false);
    if (!e.over) return;
    const idx = parseGapId(e.over.id);
    if (idx !== null) dispatch({ type: "MOVE_CARD", slotIndex: idx });
  };

  const move = (delta: number) => {
    if (!turn) return;
    const max = team.timeline.length;
    const next = slotIndex === null ? (delta > 0 ? 0 : max) : Math.min(max, Math.max(0, slotIndex + delta));
    dispatch({ type: "MOVE_CARD", slotIndex: next });
  };

  const resolution = resolveAfterTurn(state.teams, state.activeTeamIndex, state.stage);

  const next = () => {
    // Same prediction as the reveal panel's button label: the game goes on unless someone wins or the deck is empty.
    const continues = resolution.kind !== "win" && state.deck.length > 0;
    if (!state.config.autoplayNext) void player.pause().catch(() => undefined);
    else if (continues) autoplayPending.current = true;
    else void player.fadeOut().catch(() => undefined);
    dispatch({ type: "NEXT_TEAM" });
  };

  const reroll = () => {
    void player.pause().catch(() => undefined);
    dispatch({ type: "REROLL" });
  };
  const listening = phase === "listening";
  const rerollsLeft = team.rerollsLeft;
  const canReroll = listening && (rerollsLeft === null || rerollsLeft > 0);

  const override = async (year: number) => {
    if (!turn) return;
    setSavingYear(true);
    try {
      await onOverrideYear(turn.song.trackId, year);
    } finally {
      setSavingYear(false);
    }
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => setDragging(true)} onDragEnd={onDragEnd} onDragCancel={() => setDragging(false)}>
      <div className="flex flex-col gap-3 pb-64">
        {state.stage !== "normal" && (
          <div className="flex items-center gap-2 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-100">
            <span className="text-lg">{state.stage === "tiebreaker" ? "⚡" : "🏁"}</span>
            {state.stage === "tiebreaker" ? (
              <>
                <b>Tiebreaker round {state.tiebreakerRound}</b>
                <span className="text-amber-200/80">- sudden death between {state.teams.filter((t) => !t.eliminated).map((t) => t.name).join(", ")}.</span>
              </>
            ) : (
              <>
                <b>Final round</b>
                <span className="text-amber-200/80">- a team reached {state.config.targetCards} cards; everyone else gets one last turn.</span>
              </>
            )}
          </div>
        )}
        {state.teams.map((t, i) => (
          <Timeline
            key={t.id}
            team={t}
            isActive={i === state.activeTeamIndex}
            phase={phase}
            turn={turn}
            targetCards={state.config.targetCards}
            hideWrongCard={hideWrongCard}
            onPlaceAt={(idx) => dispatch({ type: "MOVE_CARD", slotIndex: idx })}
          />
        ))}
        <TurnLog log={state.log} />
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-neutral-950/85 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 py-3">
          {phase === "revealed" && turn ? (
            <RevealPanel
              turn={turn}
              team={team}
              teams={state.teams}
              stage={state.stage}
              targetCards={state.config.targetCards}
              resolution={resolution}
              deckEmpty={state.deck.length === 0}
              savingYear={savingYear}
              onOverrideYear={(y) => void override(y)}
              onNext={next}
            />
          ) : (
            <div className="flex items-center gap-5">
              <div className="shrink-0">
                {turn && slotIndex === null ? (
                  <DraggableMystery color={team.color} disabled={!listening} />
                ) : (
                  <div className="flex h-40 w-28 items-center justify-center rounded-xl border-2 border-dashed border-white/15 p-2 text-center text-xs text-neutral-400">
                    {phase === "locked" ? "Revealing..." : "The card is in your timeline. Drag it to move it, or lock it in."}
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div className="flex items-center gap-2 text-sm">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: team.color }} />
                  <span className="font-bold">{team.name}</span>
                  <span className="text-neutral-400">
                    {listening ? "- listen, then drag the mystery card into a gap of your timeline (or click a gap)." : "- locked in!"}
                  </span>
                  <span className="ml-auto text-xs text-neutral-500 tabular-nums">{state.deck.length} {state.deck.length === 1 ? "song" : "songs"} left</span>
                </div>
                <PlayerControls player={player} song={turn?.song ?? null} disabled={!listening} onError={(m) => notify(m, "error")} />
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => move(-1)} disabled={!listening || slotIndex === 0}>
                    ◀ Move left
                  </Button>
                  <Button size="sm" onClick={() => move(1)} disabled={!listening || slotIndex === team.timeline.length}>
                    Move right ▶
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={reroll}
                    disabled={!canReroll}
                    title="Draw a different song and keep your turn - e.g. you heard this one last game, or it will not play"
                  >
                    🎲 Reroll song
                    {rerollsLeft !== null && (
                      <Badge tone={rerollsLeft > 0 ? "neutral" : "danger"}>{rerollsLeft} left</Badge>
                    )}
                  </Button>
                  <Button
                    variant="success"
                    size="lg"
                    onClick={() => dispatch({ type: "LOCK" })}
                    disabled={!listening || slotIndex === null}
                    className="ml-auto min-w-40"
                  >
                    🔒 Lock it in
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <TiebreakerOverlay announcement={state.announcement} teams={state.teams} />

      <DragOverlay dropAnimation={null}>
        {dragging && turn ? (
          <div className="rotate-3 scale-105">
            <MysteryCard color={team.color} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function TurnLog({ log }: { log: LogEntry[] }) {
  if (log.length === 0) return null;
  const tone: Record<LogEntry["kind"], string> = {
    correct: "text-emerald-300",
    wrong: "text-rose-300",
    reroll: "text-amber-300",
    info: "text-neutral-300",
  };
  return (
    <details className="rounded-2xl border border-white/10 bg-white/[0.02] p-3 text-sm">
      <summary className="cursor-pointer text-neutral-400">Turn log ({log.length})</summary>
      <ul className="mt-2 flex flex-col gap-1">
        {log.slice(0, 12).map((e) => (
          <li key={e.id} className={tone[e.kind]}>
            {e.teamName && <b>{e.teamName} </b>}
            {e.text}
          </li>
        ))}
      </ul>
    </details>
  );
}
