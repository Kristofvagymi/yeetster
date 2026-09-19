import { useDndContext, useDraggable, useDroppable } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import type { Phase, Team, Turn } from "../game/types";
import { FixedCard, FlipCard, MysteryCard } from "./Card";

export const MYSTERY_DRAG_ID = "mystery";

export function gapId(teamId: string, slotIndex: number): string {
  return `gap:${teamId}:${slotIndex}`;
}

export function parseGapId(id: string | number): number | null {
  const m = /^gap:.+:(\d+)$/.exec(String(id));
  return m ? Number(m[1]) : null;
}

/** The one draggable in the game. Rendered either in the dock or inside the active timeline. */
export function DraggableMystery({
  color,
  disabled,
  children,
}: {
  color: string;
  disabled: boolean;
  children?: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: MYSTERY_DRAG_ID, disabled });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`touch-none ${disabled ? "" : "cursor-grab active:cursor-grabbing"} ${isDragging ? "opacity-30" : ""}`}
      aria-label="Mystery card - drag it into your timeline"
    >
      <MysteryCard color={color}>{children}</MysteryCard>
    </div>
  );
}

function Gap({
  teamId,
  slotIndex,
  color,
  enabled,
  ghost,
  onClick,
}: {
  teamId: string;
  slotIndex: number;
  color: string;
  enabled: boolean;
  ghost: boolean;
  onClick?: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: gapId(teamId, slotIndex), disabled: !enabled, data: { slotIndex } });
  const { active } = useDndContext();
  const dragging = Boolean(active);
  const wide = enabled && (dragging || isOver);

  return (
    <div
      ref={setNodeRef}
      onClick={enabled ? onClick : undefined}
      className={`group relative flex h-40 shrink-0 items-center justify-center transition-all duration-150 ${
        wide ? "w-14" : enabled ? "w-6" : "w-2"
      } ${enabled ? "cursor-pointer" : ""}`}
      title={enabled ? "Place the card here" : undefined}
    >
      {enabled && (
        <div
          className={`h-36 rounded-lg border-2 border-dashed transition-all ${
            isOver ? "w-10 opacity-100" : wide ? "w-8 opacity-70" : "w-1.5 border-transparent opacity-0 group-hover:w-6 group-hover:opacity-70"
          }`}
          style={{ borderColor: isOver || wide ? color : undefined, background: isOver ? `${color}33` : undefined }}
        />
      )}
      {ghost && (
        <div className="absolute inset-y-2 left-1/2 flex w-12 -translate-x-1/2 items-center justify-center rounded-lg border-2 border-dashed border-emerald-400/90 bg-emerald-400/15">
          <span className="rotate-[-90deg] whitespace-nowrap text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            here
          </span>
        </div>
      )}
    </div>
  );
}

export interface TimelineProps {
  team: Team;
  isActive: boolean;
  phase: Phase;
  turn: Turn | null;
  targetCards: number;
  /** After a wrong reveal the card shakes, then is hidden so the exit animation closes the gap. */
  hideWrongCard?: boolean;
  onPlaceAt?: (slotIndex: number) => void;
}

export function Timeline({ team, isActive, phase, turn, targetCards, hideWrongCard = false, onPlaceAt }: TimelineProps) {
  const inTurn = isActive && turn !== null && turn.teamId === team.id;
  const canPlace = inTurn && phase === "listening";
  const slot = inTurn ? turn.slotIndex : null;
  const showMysteryInRow =
    inTurn &&
    slot !== null &&
    (phase === "listening" || phase === "locked" || (phase === "revealed" && turn.result === "wrong" && !hideWrongCard));
  const ghostSlot = inTurn && phase === "revealed" && turn.result === "wrong" ? turn.correctSlotIndex ?? null : null;
  const justPlacedId = inTurn && phase === "revealed" && turn.result === "correct" ? turn.song.trackId : null;

  const items: ReactNode[] = [];
  for (let k = 0; k <= team.timeline.length; k++) {
    if (showMysteryInRow && slot === k) {
      items.push(
        <motion.div
          key="mystery"
          layout
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0, opacity: 0, transition: { duration: 0.35 } }}
          className="mx-1 shrink-0"
        >
          {phase === "listening" ? (
            <DraggableMystery color={team.color} disabled={false} />
          ) : (
            <FlipCard
              song={turn.song}
              color={team.color}
              revealed
              result={phase === "revealed" ? turn.result : undefined}
              shake={phase === "revealed" && turn.result === "wrong"}
            />
          )}
        </motion.div>,
      );
    } else {
      items.push(
        <Gap
          key={`gap-${k}`}
          teamId={team.id}
          slotIndex={k}
          color={team.color}
          enabled={canPlace}
          ghost={ghostSlot === k}
          onClick={() => onPlaceAt?.(k)}
        />,
      );
    }
    const song = team.timeline[k];
    if (song) {
      items.push(
        <motion.div key={song.trackId} layout initial={false} className="shrink-0">
          <FixedCard
            song={song}
            dimmed={!isActive && phase !== "finished"}
            badge={
              song.trackId === team.startTrackId ? (
                <span className="rounded bg-black/40 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white/80">start</span>
              ) : undefined
            }
            className={justPlacedId === song.trackId ? "ring-4 ring-emerald-400" : ""}
          />
        </motion.div>,
      );
    }
  }

  return (
    <section
      className={`rounded-2xl border p-3 transition-colors ${
        isActive ? "border-white/25 bg-white/[0.06]" : "border-white/10 bg-white/[0.02]"
      } ${team.eliminated ? "opacity-50 grayscale" : ""}`}
      aria-label={`${team.name} timeline`}
    >
      <header className="mb-2 flex items-center gap-3">
        <span className="h-3 w-3 rounded-full" style={{ background: team.color }} />
        <h3 className={`text-sm font-bold ${isActive ? "text-white" : "text-neutral-300"}`}>{team.name}</h3>
        <span className="text-xs text-neutral-400 tabular-nums">
          {team.timeline.length} / {targetCards}
        </span>
        {team.eliminated && (
          <span className="rounded-full bg-neutral-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-neutral-300">eliminated</span>
        )}
        {team.rerollsLeft !== null && !team.eliminated && (
          <span className="text-[10px] text-neutral-500" title="Rerolls left">🎲 {team.rerollsLeft}</span>
        )}
        {isActive && phase !== "finished" && (
          <span className="ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ background: `${team.color}33`, color: team.color }}>
            your turn
          </span>
        )}
      </header>
      <div className="scrollbar-thin flex items-center overflow-x-auto pb-2 pt-1">
        <AnimatePresence initial={false}>{items}</AnimatePresence>
      </div>
    </section>
  );
}
