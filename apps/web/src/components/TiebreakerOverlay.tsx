import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import type { Announcement, Team } from "../game/types";

const SHOW_MS = 4200;

/**
 * Full-screen "TIEBREAKER" flash. Appears whenever a new announcement arrives and dismisses itself;
 * a click dismisses it early. Purely decorative - no game action depends on it.
 */
export function TiebreakerOverlay({ announcement, teams }: { announcement: Announcement | null; teams: Team[] }) {
  const [visibleId, setVisibleId] = useState<number | null>(null);

  useEffect(() => {
    if (!announcement) return;
    setVisibleId(announcement.id);
    const t = window.setTimeout(() => setVisibleId((v) => (v === announcement.id ? null : v)), SHOW_MS);
    return () => window.clearTimeout(t);
  }, [announcement]);

  const show = announcement !== null && visibleId === announcement.id;
  const nameOf = (id: string) => teams.find((t) => t.id === id);
  const contenders = show ? announcement.contenderIds.map(nameOf).filter((t): t is Team => Boolean(t)) : [];
  const eliminated = show ? announcement.eliminatedIds.map(nameOf).filter((t): t is Team => Boolean(t)) : [];

  return (
    <AnimatePresence>
      {show && announcement && (
        <motion.div
          key={announcement.id}
          className="fixed inset-0 z-40 flex cursor-pointer items-center justify-center bg-black/70 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.4 } }}
          onClick={() => setVisibleId(null)}
          role="status"
          aria-live="assertive"
        >
          {/* pulsing rings */}
          {[0, 1, 2].map((i) => (
            <motion.div
              key={i}
              className="pointer-events-none absolute h-64 w-64 rounded-full border-4 border-amber-400/60"
              initial={{ scale: 0.4, opacity: 0.8 }}
              animate={{ scale: 4.5, opacity: 0 }}
              transition={{ duration: 2.2, delay: i * 0.5, repeat: Infinity, ease: "easeOut" }}
            />
          ))}
          <motion.div
            className="relative flex flex-col items-center gap-4 px-6 text-center"
            initial={{ scale: 0.3, rotate: -8, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            exit={{ scale: 1.15, opacity: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 16 }}
          >
            <motion.div
              className="bg-gradient-to-r from-amber-300 via-rose-400 to-fuchsia-500 bg-clip-text text-7xl font-black uppercase tracking-tight text-transparent drop-shadow-[0_0_30px_rgba(251,191,36,0.55)] md:text-9xl"
              animate={{ scale: [1, 1.06, 1] }}
              transition={{ duration: 0.9, repeat: Infinity, ease: "easeInOut" }}
            >
              Tiebreaker
            </motion.div>
            {announcement.round > 1 && (
              <div className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">Round {announcement.round}</div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-3 text-3xl font-black md:text-4xl">
              {contenders.map((t, i) => (
                <motion.span
                  key={t.id}
                  className="flex items-center gap-3"
                  initial={{ x: i % 2 === 0 ? -80 : 80, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  transition={{ delay: 0.25 + i * 0.12, type: "spring", stiffness: 200, damping: 18 }}
                >
                  {i > 0 && <span className="text-xl text-neutral-400">vs</span>}
                  <span className="rounded-2xl px-4 py-1 shadow-lg" style={{ background: `${t.color}33`, color: t.color, boxShadow: `0 0 30px ${t.color}55` }}>
                    {t.name}
                  </span>
                </motion.span>
              ))}
            </div>
            <motion.p
              className="max-w-md text-sm text-neutral-200"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.7 }}
            >
              Sudden death: the round is played to the end - score while the others miss and you take the game.
            </motion.p>
            {eliminated.length > 0 && (
              <motion.p className="text-xs text-neutral-400" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }}>
                Eliminated: {eliminated.map((t) => t.name).join(", ")}
              </motion.p>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
