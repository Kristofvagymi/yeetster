import { AnimatePresence, motion } from "motion/react";
import { useCallback, useRef, useState } from "react";

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "error" | "success";
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const notify = useCallback(
    (message: string, tone: Toast["tone"] = "info", ttlMs = tone === "error" ? 8000 : 4000) => {
      const id = ++seq.current;
      setToasts((t) => [...t, { id, message, tone }]);
      window.setTimeout(() => dismiss(id), ttlMs);
    },
    [dismiss],
  );

  return { toasts, notify, dismiss };
}

export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed right-4 top-4 z-50 flex w-80 max-w-[90vw] flex-col gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 40 }}
            className={`pointer-events-auto rounded-xl border px-3 py-2 text-sm shadow-lg backdrop-blur ${
              t.tone === "error"
                ? "border-rose-500/50 bg-rose-950/80 text-rose-100"
                : t.tone === "success"
                  ? "border-emerald-500/50 bg-emerald-950/80 text-emerald-100"
                  : "border-white/15 bg-neutral-900/90 text-neutral-100"
            }`}
            onClick={() => onDismiss(t.id)}
            role="alert"
          >
            {t.message}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
