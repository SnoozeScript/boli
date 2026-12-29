// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CallPlayer, waveform } from "../src/web/CallPlayer";
import { speechFrames, turnStarts } from "../src/web/call-timing";

test("waveform keeps silence flat and places a peak in the right time interval", () => {
  const samples = new Float32Array(1440);
  const heights = () => Array.from(waveform(samples).matchAll(/v(\d+)/g), (m) => Number(m[1]));
  const silent = heights();
  expect(silent).toHaveLength(144);
  expect(silent.every((height) => height === 1)).toBe(true);
  samples[720] = -0.8;
  const recording = heights();
  expect(recording[72]).toBe(Math.max(...recording));
  expect(recording[72]).toBeGreaterThan(1);
  expect(recording.filter((height) => height > 1)).toHaveLength(1);
});

test("call playback exposes named controls and a local WAV download", () => {
  const html = renderToStaticMarkup(
    <CallPlayer
      audioRef={{ current: null }}
      onActivity={() => {}}
      src="blob:sample"
      blob={new Blob()}
      onError={() => {}}
    />,
  );
  for (const label of [
    "Play recording",
    "Seek recording",
    "Playback speed",
    "Mute recording",
    "Recording volume",
    "Download recording",
  ])
    expect(html).toContain(`aria-label="${label}"`);
  expect(html).toContain('download="call.wav"');
  expect(html).toContain('href="blob:sample"');
  expect(html).not.toContain(" controls=");
});

test("isolated speech channels match the turn order despite pauses within an answer", () => {
  const agent = new Float32Array(4000);
  agent.fill(0.4, 200, 500);
  agent.fill(0.3, 1000, 1400);
  agent.fill(0.6, 2900, 3500);
  const caller = new Float32Array(4000);
  caller.fill(0.3, 1700, 2450);
  const turns = [
    { role: "agent", content: "First question" },
    { role: "user", content: "Answer" },
    { role: "assistant", content: "Next question" },
  ] as const;
  const starts = turnStarts([speechFrames(caller, 1000), speechFrames(agent, 1000)], [...turns]);
  expect(starts).toHaveLength(3);
  expect(starts[0]).toBeCloseTo(0.16);
  expect(starts[1]).toBeCloseTo(1.64);
  expect(starts[2]).toBeCloseTo(2.84);
});

test("mono and duplicate stereo follow speech gaps, and silent calls have no invented times", () => {
  const mono = new Float32Array(2000);
  const turns = [
    { role: "agent", content: "Hello" },
    { role: "user", content: "Hi" },
  ] as const;
  expect(turnStarts([speechFrames(mono, 1000)], [...turns])).toEqual([]);
  mono.fill(0.5, 0, 700);
  mono.fill(0.5, 1200, 1650);
  const frames = speechFrames(mono, 1000);
  for (const channels of [[frames], [frames, frames]]) {
    expect(turnStarts(channels, [...turns])).toEqual([0, 1.16]);
  }
});

test("a missing pause does not duplicate the next real transition", () => {
  const frames = Array.from({ length: 105 }, (_, i) => i < 32 || i >= 37);
  const starts = turnStarts(
    [frames],
    Array.from({ length: 3 }, () => ({ role: "agent", content: "Hello" })),
  );
  expect(starts).toHaveLength(3);
  expect(starts[1]).toBeCloseTo(1.44);
  expect(starts[2]).toBeGreaterThan(2.5);
});
