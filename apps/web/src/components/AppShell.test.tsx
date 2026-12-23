// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";

function renderShell(onEndGame?: () => void) {
  return render(
    <AppShell
      status={{ loggedIn: true, isPremium: true, displayName: "Host" }}
      onLibrary={vi.fn()}
      onLogout={vi.fn()}
      onHome={vi.fn()}
      onEndGame={onEndGame}
    >
      <p>board</p>
    </AppShell>,
  );
}

describe("AppShell - End game", () => {
  afterEach(cleanup);

  it("is only there while a game is running", () => {
    renderShell();
    expect(screen.queryByRole("button", { name: /end game/i })).toBeNull();
  });

  it("asks before ending, and can be cancelled", () => {
    const onEndGame = vi.fn();
    renderShell(onEndGame);

    fireEvent.click(screen.getByRole("button", { name: /end game/i }));
    expect(onEndGame).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(screen.getByRole("button", { name: /end game/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /end game/i }));
    fireEvent.click(screen.getByRole("button", { name: /yes, end it/i }));
    expect(onEndGame).toHaveBeenCalledTimes(1);
  });
});
