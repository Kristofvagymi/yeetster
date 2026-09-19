import type { AuthStatus } from "@yeetster/shared";
import { loginUrl } from "../api/client";
import { Button, Panel } from "../components/ui";

export function LoginScreen({
  status,
  loading,
  onLogout,
}: {
  status: AuthStatus | null;
  loading: boolean;
  onLogout: () => void;
}) {
  const loggedInNotPremium = status?.loggedIn && !status.isPremium;
  return (
    <div className="mx-auto flex min-h-full max-w-xl flex-col items-center justify-center gap-8 px-6 py-16 text-center">
      <div>
        <div className="text-6xl">🎵</div>
        <h1 className="mt-4 text-5xl font-black tracking-tight">Yeetster</h1>
        <p className="mt-3 text-neutral-300">
          A Hitster-style timeline game for any Spotify playlist. Listen, argue, drag the card into the right year, lock it in.
        </p>
      </div>
      <Panel className="w-full">
        {loggedInNotPremium ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-amber-200">
              Hi {status?.displayName}. Your Spotify account is <b>{status?.product}</b>, but full-track playback in the browser needs
              <b> Spotify Premium</b>. Log out and connect a Premium account to play.
            </p>
            <Button variant="secondary" onClick={onLogout}>
              Log out
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-neutral-300">Connect the Spotify Premium account that will play the music on this computer.</p>
            <a
              href={loginUrl}
              className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#1DB954] px-6 py-3 text-base font-bold text-black transition hover:bg-[#1ed760] ${loading ? "pointer-events-none opacity-60" : ""}`}
            >
              <SpotifyMark /> Connect Spotify
            </a>
            <p className="text-xs text-neutral-500">
              Works in desktop Chrome, Edge or Firefox. Open this page at <code>127.0.0.1</code>, not <code>localhost</code>.
            </p>
          </div>
        )}
      </Panel>
    </div>
  );
}

function SpotifyMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.6.6 0 0 1-.9.2c-2.4-1.5-5.4-1.8-9-1a.6.6 0 1 1-.3-1.2c3.9-.9 7.3-.5 10 1.1.3.2.4.6.2.9zm1.2-2.7a.8.8 0 0 1-1.1.3c-2.7-1.7-6.9-2.2-10.1-1.2a.8.8 0 1 1-.5-1.5c3.7-1.1 8.3-.6 11.4 1.3.4.2.5.7.3 1.1zm.1-2.8C14.6 9 9.2 8.8 6.1 9.7a.9.9 0 1 1-.5-1.8c3.6-1.1 9.5-.9 13.2 1.3a.9.9 0 0 1-.9 1.7z" />
    </svg>
  );
}
