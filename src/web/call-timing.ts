// SPDX-License-Identifier: AGPL-3.0-or-later
import type { CallDetails } from "../shared";

type Turns = CallDetails["messages"];
const frame = 0.04;

// Keep only a speech mask per channel after the player has decoded the recording.
export function speechFrames(samples: Float32Array, sampleRate: number) {
  const size = Math.round(sampleRate * frame);
  const energy = Array.from({ length: Math.ceil(samples.length / size) }, (_, i) => {
    let sum = 0;
    const end = Math.min(samples.length, (i + 1) * size);
    for (let j = i * size; j < end; j++) sum += (samples[j] ?? 0) ** 2;
    return Math.sqrt(sum / size);
  });
  const sorted = [...energy].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
  const loud = sorted[Math.floor(sorted.length * 0.98)] ?? 0;
  const threshold = Math.max(0.001, loud * 0.06, Math.min(floor * 3, loud * 0.45));
  return energy.map(
    (level, i) =>
      level > threshold && ((energy[i - 1] ?? 0) > threshold || (energy[i + 1] ?? 0) > threshold),
  );
}

type Gap = { index: number; score: number };

// A caller may interrupt a prompt or speak twice before the next question.
// For synthesized speech, compare candidate partitions against the relative
// prompt lengths. Cap the search for unusually long or noisy recordings.
function promptCuts(gaps: Gap[], turns: Turns, length: number) {
  if (turns.length < 2 || turns.length > 100 || gaps.length < turns.length) return;
  const candidates = gaps.slice(0, turns.length * 3).sort((a, b) => a.index - b.index);
  candidates.push({ index: length, score: 0 });
  const weights = turns.map((t) => Math.max(4, t.content.trim().length));
  const total = weights.reduce((sum, w) => sum + w, 0);
  let paths = [{ end: 0, cost: 0, cuts: [] as number[] }];
  for (const [i, weight] of weights.entries()) {
    const expected = (length * weight) / total;
    const next: typeof paths = [];
    for (const gap of candidates) {
      if ((i === weights.length - 1) !== (gap.index === length)) continue;
      let best: (typeof paths)[number] | undefined,
        cost = Infinity;
      for (const path of paths) {
        if (path.end >= gap.index) break;
        const ratio = (gap.index - path.end) / expected;
        const penalty = path.cost + Math.log(ratio) ** 2;
        if (penalty < cost) {
          best = path;
          cost = penalty;
        }
      }
      if (best)
        next.push({
          end: gap.index,
          cost: cost - 0.3 * Math.min(1, gap.score / 40),
          cuts: [...best.cuts, gap.index],
        });
    }
    paths = next;
  }
  return paths[0]?.cuts.slice(0, -1);
}

// Sarvam returns ordered messages without offsets. Prefer pauses containing
// speech from the opposite channel over pauses within the same utterance.
function split(frames: boolean[], turns: Turns, other?: boolean[]) {
  if (!turns.length) return [];
  const voiced: number[] = [];
  const breaks: Gap[] = [];
  let overlap = 0;
  for (const [i, active] of frames.entries()) {
    if (!active) {
      if (other?.[i]) overlap++;
      continue;
    }
    const previous = voiced.at(-1);
    if (previous !== undefined && i - previous >= 5)
      breaks.push({ index: voiced.length, score: i - previous + overlap * 3 });
    voiced.push(i);
    overlap = 0;
  }
  if (voiced.length < turns.length) return [];
  breaks.sort((a, b) => b.score - a.score);
  const prompts =
    other && turns.every((t) => t.role !== "user")
      ? promptCuts(breaks, turns, voiced.length)
      : undefined;
  const cuts = new Set(prompts ?? breaks.slice(0, turns.length - 1).map((b) => b.index));
  // With no clear pause, divide voiced time by relative utterance length.
  if (cuts.size < turns.length - 1) {
    const weights = turns.map((t) => Math.max(3, t.content.trim().length));
    const total = weights.reduce((a, b) => a + b, 0);
    // Keep a real pause near its closest predicted boundary and fill only
    // the missing boundaries. Reserve at least one frame for each turn.
    let sum = 0;
    let previous = 0;
    const targets = weights.slice(0, -1).map((weight, index) => {
      sum += weight;
      const target = Math.round((sum / total) * voiced.length);
      previous = Math.min(voiced.length - turns.length + index + 1, Math.max(previous + 1, target));
      return previous;
    });
    for (const cut of cuts) {
      let nearest = 0;
      for (const [i, target] of targets.entries()) {
        if (Math.abs(target - cut) < Math.abs((targets[nearest] ?? 0) - cut)) nearest = i;
      }
      targets.splice(nearest, 1);
    }
    for (const target of targets) cuts.add(target);
  }
  if (cuts.size !== turns.length - 1) return [];
  return [0, ...Array.from(cuts).sort((a, b) => a - b)].map((i) => {
    const start = voiced[i] ?? 0;
    const afterPause = i === 0 || start > (voiced[i - 1] ?? 0) + 1;
    return Math.max(0, start - (afterPause ? 1 : 0)) * frame;
  });
}

export function turnStarts(channels: boolean[][], turns: Turns) {
  const [left, right] = channels;
  if (!left || !turns.length) return [];
  if (!right) return split(left, turns);
  // Sarvam WAVs place the caller on the left and agent on the right.
  const caller = split(
    left,
    turns.filter((t) => t.role === "user"),
    right,
  );
  const agent = split(
    right,
    turns.filter((t) => t.role !== "user"),
    left,
  );
  // A stray sound on the caller track can shift every subsequent answer.
  // Anchor each uninterrupted group of replies to the surrounding prompts.
  if (agent.length && left.some((v, i) => v && !right[i]) && right.some((v, i) => v && !left[i])) {
    let prompt = 0;
    const anchored: number[] = [];
    for (let i = 0; i < turns.length; ) {
      if (turns[i]?.role !== "user") {
        anchored.push(agent[prompt++] ?? -1);
        i++;
        continue;
      }
      const first = i;
      while (turns[i]?.role === "user") i++;
      const from = Math.max(0, Math.round((agent[prompt - 1] ?? 0) / frame));
      const until = Math.round((agent[prompt] ?? left.length * frame) / frame);
      const range = left.slice(from, until);
      // Ignore agent leakage when there is clear independent caller speech.
      const isolated = range.map((v, j) => v && !right[from + j]);
      const speech = isolated.some((v, j) => v && isolated[j + 1]) ? isolated : range;
      const group = split(speech, turns.slice(first, i));
      if (group.length !== i - first) break;
      for (const start of group) anchored.push(from * frame + start);
    }
    if (anchored.length === turns.length && anchored.every((t, i) => t > (anchored[i - 1] ?? -1)))
      return anchored;
  }
  let c = 0;
  let a = 0;
  const starts = turns.map((t) => (t.role === "user" ? caller[c++] : agent[a++]) ?? -1);
  if (starts.every((start, i) => start > (starts[i - 1] ?? -1))) return starts;
  // Mixed or duplicated stereo channels can contradict the transcript order.
  return split(
    left.map((v, i) => v || !!right[i]),
    turns,
  );
}

// Allow a short lead-in for quiet consonants without jumping into the prior turn.
export function turnClip(starts: number[], index: number) {
  const start = starts[index];
  if (start === undefined) return;
  const previous = starts[index - 1] ?? 0;
  return {
    index,
    start: Math.max(start - 0.24, (start + previous) / 2),
    end: starts[index + 1] ?? Infinity,
  };
}
