// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TeamSetupScreen } from "./TeamSetupScreen";

function renderScreen() {
  const onStart = vi.fn();
  render(
    <TeamSetupScreen
      source={{ kind: "playlist", name: "Party" }}
      songCount={40}
      unverifiedCount={0}
      lastTeams={[]}
      onStart={onStart}
      onChangeSongs={vi.fn()}
    />,
  );
  return {
    onStart,
    autoplay: () => screen.getByRole("switch", { name: /autoplay next song/i }),
    start: () => fireEvent.click(screen.getByRole("button", { name: /start game/i })),
  };
}

describe("TeamSetupScreen - autoplay", () => {
  afterEach(cleanup);

  it("is off by default", () => {
    const { onStart, autoplay, start } = renderScreen();
    expect(autoplay().getAttribute("aria-checked")).toBe("false");
    start();
    expect(onStart).toHaveBeenCalledWith(expect.any(Array), { targetCards: 10, rerollsPerTeam: null, autoplayNext: false });
  });

  it("starts the game with autoplay once switched on", () => {
    const { onStart, autoplay, start } = renderScreen();
    fireEvent.click(autoplay());
    expect(autoplay().getAttribute("aria-checked")).toBe("true");
    start();
    expect(onStart.mock.calls[0][1]).toMatchObject({ autoplayNext: true });
  });
});
