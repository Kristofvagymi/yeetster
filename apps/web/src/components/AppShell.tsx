import type { AuthStatus } from "@yeetster/shared";
import type { ReactNode } from "react";
import { Button } from "./ui";

export function AppShell({
  status,
  subtitle,
  onLibrary,
  onLogout,
  onHome,
  children,
}: {
  status: AuthStatus | null;
  subtitle?: string;
  onLibrary: () => void;
  onLogout: () => void;
  onHome: () => void;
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
