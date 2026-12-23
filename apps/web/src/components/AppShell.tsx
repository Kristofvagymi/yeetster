import type { AuthStatus } from "@yeetster/shared";
import { useState, type ReactNode } from "react";
import { Button } from "./ui";

export function AppShell({
  status,
  subtitle,
  onLibrary,
  onLogout,
  onHome,
  onEndGame,
  children,
}: {
  status: AuthStatus | null;
  subtitle?: string;
  onLibrary: () => void;
  onLogout: () => void;
  onHome: () => void;
  /** Set only while a game is on the board; shows the "End game" button. */
  onEndGame?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-neutral-950/70 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-2.5">
          <button type="button" onClick={onHome} className="flex items-center gap-2 text-left cursor-pointer">
            <span className="text-2xl">🎵</span>
            <span className="text-lg font-black tracking-tight">Yeetster</span>
          </button>
          {subtitle && <span className="truncate text-sm text-neutral-400">{subtitle}</span>}
          <div className="ml-auto flex items-center gap-2">
            {onEndGame && <EndGameButton onConfirm={onEndGame} />}
            <Button variant="ghost" size="sm" onClick={onLibrary}>
              Song library
            </Button>
            {status?.loggedIn && (
              <>
                <span className="hidden text-xs text-neutral-400 sm:inline" title={status.product}>
                  {status.displayName}
                </span>
                <Button variant="ghost" size="sm" onClick={onLogout}>
                  Log out
                </Button>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}

/** Ending a game cannot be undone, so it takes a second click. */
function EndGameButton({ onConfirm }: { onConfirm: () => void }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setConfirming(true)} title="Stop this game and show the standings">
        🏁 End game
      </Button>
    );
  }
  return (
    <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 py-0.5 pl-2.5 pr-0.5">
      <span className="text-xs text-rose-100">End this game?</span>
      <Button variant="danger" size="sm" onClick={onConfirm} autoFocus>
        Yes, end it
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </div>
  );
}
