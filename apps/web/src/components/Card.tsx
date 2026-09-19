import type { Song } from "@yeetster/shared";
import { motion } from "motion/react";
import type { CSSProperties, ReactNode } from "react";
import { gradientFor } from "../game/gradients";

export const CARD_W = 112;
export const CARD_H = 160;
export const CARD_SIZE_CLASS = "w-28 h-40 shrink-0";

export function FixedCard({
  song,
  badge,
  dimmed = false,
  className = "",
  style,
}: {
  song: Song;
  badge?: ReactNode;
  dimmed?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const unverified = song.yearSource === "spotify_fallback";
  return (
    <div
      className={`${CARD_SIZE_CLASS} relative overflow-hidden rounded-xl text-white shadow-lg shadow-black/40 ring-1 ring-white/15 ${dimmed ? "opacity-60" : ""} ${className}`}
      style={{ background: gradientFor(song.trackId), ...style }}
      title={`${song.artists.join(", ")} - ${song.title}`}
    >
      {song.coverUrl && (
        <img
          src={song.coverUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-25 mix-blend-luminosity"
          draggable={false}
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/10" />
      <div className="relative flex h-full flex-col justify-between p-2">
        <div className="flex items-start justify-between gap-1">
          {badge ?? <span />}
          {unverified && (
            <span className="rounded bg-black/40 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-200" title="Year could not be verified">
              ?
            </span>
          )}
        </div>
        <div className="text-center text-4xl font-black leading-none text-shadow tabular-nums">{song.year}</div>
        <div className="min-h-[2.4rem]">
          <div className="truncate text-[11px] font-bold leading-tight text-shadow">{song.title}</div>
          <div className="truncate text-[10px] leading-tight text-white/85 text-shadow">{song.artists.join(", ")}</div>
        </div>
      </div>
    </div>
  );
}

export function MysteryCard({
  color,
  children,
  className = "",
  glow = true,
  style,
}: {
  color: string;
  children?: ReactNode;
  className?: string;
  glow?: boolean;
  style?: CSSProperties;
}) {
  return (
    <div
      className={`${CARD_SIZE_CLASS} relative overflow-hidden rounded-xl border border-white/15 bg-neutral-900 text-white shadow-xl shadow-black/50 ${glow ? "mystery-glow" : ""} ${className}`}
      style={{ ["--team" as string]: color, ...style }}
    >
      <div className="shimmer absolute inset-0" />
      <div className="relative flex h-full flex-col items-center justify-between p-2">
        <span className="text-[10px] font-semibold uppercase tracking-widest text-white/60">mystery</span>
        <span className="text-6xl font-black leading-none text-white/90" style={{ color }}>
          ?
        </span>
        <div className="flex h-8 items-center justify-center">{children}</div>
      </div>
    </div>
  );
}

/**
 * Mystery card that flips over to its real face. `revealed` triggers the flip;
 * `result` colours the revealed face (wrong = red tint, correct = green glow).
 */
export function FlipCard({
  song,
  color,
  revealed,
  result,
  shake = false,
}: {
  song: Song;
  color: string;
  revealed: boolean;
  result?: "correct" | "wrong";
  shake?: boolean;
}) {
  return (
    <motion.div
      className={`${CARD_SIZE_CLASS} relative preserve-3d`}
      animate={{
        rotateY: revealed ? 180 : 0,
        x: shake ? [0, -10, 10, -8, 8, -4, 4, 0] : 0,
      }}
      transition={{ rotateY: { duration: 0.6, ease: "easeInOut" }, x: { duration: 0.6 } }}
      style={{ perspective: 800 }}
    >
      <div className="absolute inset-0 backface-hidden">
        <MysteryCard color={color} glow={!revealed} />
      </div>
      <div className="absolute inset-0 backface-hidden" style={{ transform: "rotateY(180deg)" }}>
        <FixedCard
          song={song}
          className={
            result === "correct"
              ? "ring-4 ring-emerald-400 shadow-emerald-500/40"
              : result === "wrong"
                ? "ring-4 ring-rose-500 shadow-rose-500/40"
                : ""
          }
        />
        {result === "wrong" && <div className="pointer-events-none absolute inset-0 rounded-xl bg-rose-600/35" />}
      </div>
    </motion.div>
  );
}
