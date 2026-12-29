// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { elapsed, peaks } from "../src/web/CallTimeline";
import { turnClip, turnStarts } from "../src/web/call-timing";

test("waveforms reflect recorded energy and silence, including short clips", () => {
  expect(peaks(new Float32Array([0, 0, 0.8, -1]), 2)).toBe("M1.5 12.5v1M4.5 1v24");
  expect(peaks(new Float32Array(0), 2)).not.toContain("NaN");
  expect(elapsed(96.48)).toBe("1:36");
});
test("speaker activity provides ordered seek points without fabricating silent turns", () => {
  const caller = Array.from({ length: 100 }, (_, i) => i >= 50);
  const agent = caller.map((x) => !x);
  const messages = [
    { role: "assistant" as const, content: "Question" },
    { role: "user" as const, content: "Answer" },
  ];
  expect(turnStarts([caller, agent], messages)).toEqual([0, 1.96]);
  expect(turnStarts([[false, false]], messages)).toEqual([]);
});

test("caller turns stay between agent prompts despite leading caller noise", () => {
  const agent = Array.from({ length: 200 }, (_, i) => (i >= 10 && i < 70) || (i >= 100 && i < 155));
  const caller = agent.map((_, i) => i < 4 || (i >= 74 && i < 85) || (i >= 160 && i < 176));
  const starts = turnStarts(
    [caller, agent],
    [
      { role: "agent", content: "Hello" },
      { role: "user", content: "Hi" },
      { role: "agent", content: "How are you?" },
      { role: "user", content: "Good" },
    ],
  );
  expect(starts[1]).toBeCloseTo(2.92);
  expect(starts[3]).toBeCloseTo(6.36);
  const clip = turnClip(starts, 1);
  expect(clip?.start).toBeCloseTo(2.68);
  expect(clip?.end).toBe(starts[2]);
  expect(turnClip(starts, 3)?.end).toBe(Infinity);
  expect(turnClip([], 0)).toBeUndefined();
});
