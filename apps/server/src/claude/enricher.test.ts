import type Anthropic from "@anthropic-ai/sdk";
import type { PlaylistTrack } from "@yeetster/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addUsage,
  clampStart,
  emptyUsage,
  enrichBatch,
  estimateUsd,
  fallbackRecord,
  heuristicStartMs,
  needsVerification,
  toSongRecord,
  usageOf,
  verifyTrack,
} from "./enricher.js";

// Replace only messages.parse; everything else (error classes, constructor) stays real.
const { parse } = vi.hoisted(() => ({ parse: vi.fn() }));
vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class FakeAnthropic extends actual.default {
    override messages = { parse } as unknown as InstanceType<typeof actual.default>["messages"];
  }
  return { ...actual, default: FakeAnthropic };
});

const track: PlaylistTrack = {
  trackId: "t1",
  uri: "spotify:track:t1",
  title: "Song",
  artists: ["A"],
  album: "Album",
  albumType: "album",
  spotifyReleaseDate: "2011-05-01",
  spotifyReleaseYear: 2011,
  durationMs: 240_000,
};

describe("start position", () => {
  it("clamps into [0, duration - 20s]", () => {
    expect(clampStart(-5, 240_000)).toBe(0);
    expect(clampStart(230_000, 240_000)).toBe(220_000);
    expect(clampStart(60_500.7, 240_000)).toBe(60_500);
  });

  it("heuristic is 35% capped at 45s", () => {
    expect(heuristicStartMs(240_000)).toBe(45_000);
    expect(heuristicStartMs(100_000)).toBe(35_000);
    expect(heuristicStartMs(50_000)).toBe(17_500);
  });
});

describe("toSongRecord", () => {
  it("uses the model year and start when plausible", () => {
    const rec = toSongRecord(
      track,
      { track_id: "t1", year: 1975, year_confidence: "high", start_ms: 52_000, start_confidence: "medium", notes: "ok" },
      "claude",
    );
    expect(rec).toMatchObject({ year: 1975, yearSource: "claude", yearConfidence: "high", startMs: 52_000, startSource: "claude" });
  });

  it("falls back to the Spotify year when the model year is missing or absurd", () => {
    const missing = toSongRecord(
      track,
      { track_id: "t1", year: null, year_confidence: "low", start_ms: null, start_confidence: "low", notes: "" },
      "claude",
    );
    expect(missing).toMatchObject({ year: 2011, yearSource: "spotify_fallback", yearConfidence: "low", startMs: 45_000, startSource: "heuristic" });

    const absurd = toSongRecord(
      track,
      { track_id: "t1", year: 1850, year_confidence: "high", start_ms: 10, start_confidence: "high", notes: "" },
      "claude_web",
    );
    expect(absurd.yearSource).toBe("spotify_fallback");
  });

  it("ignores a low-confidence start and clamps a late one", () => {
    const low = toSongRecord(
      track,
      { track_id: "t1", year: 2011, year_confidence: "high", start_ms: 90_000, start_confidence: "low", notes: "" },
      "claude",
    );
    expect(low.startSource).toBe("heuristic");
    const late = toSongRecord(
      track,
      { track_id: "t1", year: 2011, year_confidence: "high", start_ms: 239_000, start_confidence: "high", notes: "" },
      "claude",
    );
    expect(late.startMs).toBe(220_000);
  });
});

describe("needsVerification", () => {
  it("flags null, low-confidence and implausible years", () => {
    const base = { track_id: "t1", start_ms: null, start_confidence: "low" as const, notes: "" };
    expect(needsVerification({ ...base, year: null, year_confidence: "high" })).toBe(true);
    expect(needsVerification({ ...base, year: 1999, year_confidence: "low" })).toBe(true);
    expect(needsVerification({ ...base, year: 3000, year_confidence: "high" })).toBe(true);
    expect(needsVerification({ ...base, year: 1999, year_confidence: "medium" })).toBe(false);
  });
});

describe("fallbackRecord", () => {
  it("is flagged unverified and uses the Spotify year", () => {
    const rec = fallbackRecord(track, "boom");
    expect(rec.yearSource).toBe("spotify_fallback");
    expect(rec.year).toBe(2011);
    expect(rec.notes).toContain("boom");
  });
});

const result = { track_id: "t1", year: 1975, year_confidence: "high", start_ms: 52_000, start_confidence: "medium", notes: "" };

function fakeResponse(overrides: Partial<Anthropic.Message> & { parsed_output?: unknown }): unknown {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5",
    content: [],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: 100,
      output_tokens: 20,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      server_tool_use: null,
    },
    parsed_output: result,
    ...overrides,
  };
}

function usage(u: Partial<Anthropic.Usage>): Anthropic.Usage {
  return {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: null,
    cache_creation_input_tokens: null,
    cache_creation: null,
    server_tool_use: null,
    service_tier: null,
    ...u,
  } as Anthropic.Usage;
}

describe("usage accounting", () => {
  it("counts cached tokens in the total and separately", () => {
    const u = usageOf({
      usage: usage({
        input_tokens: 100,
        output_tokens: 30,
        cache_read_input_tokens: 900,
        cache_creation_input_tokens: 50,
        server_tool_use: { web_search_requests: 2, web_fetch_requests: 0 },
      }),
    });
    expect(u).toEqual({ inputTokens: 1050, outputTokens: 30, cacheReadInputTokens: 900, cacheCreationInputTokens: 50, webSearches: 2 });
  });

  it("treats missing cache fields as zero", () => {
    expect(usageOf({ usage: usage({ input_tokens: 10, output_tokens: 5 }) })).toEqual({
      ...emptyUsage(),
      inputTokens: 10,
      outputTokens: 5,
    });
  });

  it("adds every field", () => {
    const total = emptyUsage();
    addUsage(total, { inputTokens: 10, outputTokens: 1, cacheReadInputTokens: 4, cacheCreationInputTokens: 2, webSearches: 1 });
    addUsage(total, { inputTokens: 20, outputTokens: 2, cacheReadInputTokens: 8, cacheCreationInputTokens: 0, webSearches: 0 });
    expect(total).toEqual({ inputTokens: 30, outputTokens: 3, cacheReadInputTokens: 12, cacheCreationInputTokens: 2, webSearches: 1 });
  });

  it("prices cache reads at 10% and cache writes at 125% of the input price", () => {
    const uncached = estimateUsd("claude-sonnet-5", { ...emptyUsage(), inputTokens: 1_000_000 });
    expect(uncached).toBeCloseTo(2, 6);
    const read = estimateUsd("claude-sonnet-5", { ...emptyUsage(), inputTokens: 1_000_000, cacheReadInputTokens: 1_000_000 });
    expect(read).toBeCloseTo(0.2, 6);
    const write = estimateUsd("claude-sonnet-5", { ...emptyUsage(), inputTokens: 1_000_000, cacheCreationInputTokens: 1_000_000 });
    expect(write).toBeCloseTo(2.5, 6);
    const mixed = estimateUsd("claude-sonnet-5", {
      inputTokens: 1_000_000,
      outputTokens: 100_000,
      cacheReadInputTokens: 500_000,
      cacheCreationInputTokens: 100_000,
      webSearches: 3,
    });
    // 400k uncached @ $2 + 500k reads @ $0.2 + 100k writes @ $2.5 + 100k out @ $10 + 3 searches @ $0.01
    expect(mixed).toBeCloseTo(0.8 + 0.1 + 0.25 + 1 + 0.03, 6);
  });
});

describe("request shape", () => {
  beforeEach(() => parse.mockReset());

  it("pass 1 marks the system prompt as a cache breakpoint", async () => {
    parse.mockResolvedValueOnce(fakeResponse({ parsed_output: { results: [result] } }));
    const { results, usage: u } = await enrichBatch([track]);
    expect(results).toEqual([result]);
    expect(u.inputTokens).toBe(100);

    const params = parse.mock.calls[0][0] as Anthropic.MessageCreateParams;
    expect(params.system).toEqual([expect.objectContaining({ type: "text", cache_control: { type: "ephemeral" } })]);
    expect(params.tools).toBeUndefined();
  });

  it("pass 2 marks the system prompt, keeps web search, and sums usage across pause_turn resumes", async () => {
    const searchTurn: Anthropic.ContentBlock[] = [{ type: "text", text: "searching...", citations: null }];
    parse
      .mockResolvedValueOnce(
        fakeResponse({
          stop_reason: "pause_turn",
          content: searchTurn,
          parsed_output: null,
          usage: usage({ input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 600, server_tool_use: { web_search_requests: 2, web_fetch_requests: 0 } }),
        }),
      )
      .mockResolvedValueOnce(
        fakeResponse({
          usage: usage({ input_tokens: 40, output_tokens: 30, cache_read_input_tokens: 3000, cache_creation_input_tokens: 200 }),
        }),
      );

    const { result: verified, usage: u } = await verifyTrack(track);
    expect(verified).toEqual(result);
    expect(u).toEqual({ inputTokens: 3940, outputTokens: 80, cacheReadInputTokens: 3000, cacheCreationInputTokens: 800, webSearches: 2 });

    expect(parse).toHaveBeenCalledTimes(2);
    for (const call of parse.mock.calls) {
      const params = call[0] as Anthropic.MessageCreateParams;
      expect(params.system).toEqual([expect.objectContaining({ type: "text", cache_control: { type: "ephemeral" } })]);
      expect(params.tools).toEqual([expect.objectContaining({ type: "web_search_20260209", name: "web_search" })]);
    }
    // The resume echoes the paused assistant turn back unchanged.
    const resume = parse.mock.calls[1][0] as Anthropic.MessageCreateParams;
    expect(resume.messages).toHaveLength(2);
    expect(resume.messages[1]).toEqual({ role: "assistant", content: searchTurn });
  });
});
