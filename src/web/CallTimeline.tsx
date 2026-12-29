// SPDX-License-Identifier: AGPL-3.0-or-later
import { Download, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { CallDetails } from "../shared";
import { speechFrames, type turnClip, turnStarts } from "./call-timing";

export const elapsed = (n: number) =>
  `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;
export function peaks(input: Float32Array, bars = 172) {
  const values = Array.from({ length: bars }, (_, i) => {
    let max = 0;
    const end = Math.floor((input.length * (i + 1)) / bars);
    for (let j = Math.floor((input.length * i) / bars); j < end; j++)
      max = Math.max(max, Math.abs(input[j] ?? 0));
    return max;
  });
  const scale = Math.max(0.001, ...values);
  return values
    .map((v, i) => {
      const h = 1 + Math.round(23 * Math.sqrt(v / scale));
      return `M${i * 3 + 1.5} ${13 - h / 2}v${h}`;
    })
    .join("");
}

export function CallTimeline({
  audio,
  clip,
  recording,
  messages,
  onStarts,
  onActive,
}: {
  audio: RefObject<HTMLAudioElement | null>;
  clip?: RefObject<ReturnType<typeof turnClip>>;
  recording: { src: string; blob: Blob };
  messages: CallDetails["messages"];
  onStarts: (v: number[]) => void;
  onActive: (i: number) => void;
}) {
  const [paths, draw] = useState<string[]>([]);
  const [playing, play] = useState(false);
  const [muted, mute] = useState(false);
  const [speed, rate] = useState(1);
  const [length, duration] = useState(0);
  const [time, update] = useState(0);
  const [failed, fail] = useState(false);
  const seek = useRef<HTMLInputElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const paint = useRef<HTMLDivElement>(null);
  const timings = useRef<number[]>([]);
  useEffect(() => {
    let stopped = false;
    async function decode() {
      const buffer = await new OfflineAudioContext(2, 1, 8000).decodeAudioData(
        await recording.blob.arrayBuffer(),
      );
      if (stopped) return;
      const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) =>
        buffer.getChannelData(i),
      );
      const activity = channels.map((x) => speechFrames(x, buffer.sampleRate));
      const starts = turnStarts(activity, messages);
      timings.current = starts;
      onStarts(starts);
      draw(channels.map((x) => peaks(x)).reverse());
    }
    void decode().catch(() => draw([]));
    return () => {
      stopped = true;
    };
  }, [recording, messages, onStarts]);
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    let frame = 0,
      previous = -1,
      second = -1;
    function tick() {
      if (!el) return;
      const t = el.currentTime;
      if (clip?.current && !el.seeking && t >= clip.current.end) {
        clip.current = undefined;
        el.pause();
      }
      const progress = el.duration ? Math.min(100, (t * 100) / el.duration) : 0;
      if (seek.current) seek.current.value = String(t);
      if (marker.current) marker.current.style.transform = `translateX(${progress}%)`;
      if (paint.current) paint.current.style.clipPath = `inset(0 ${100 - progress}% 0 0)`;
      if (second !== Math.floor(t)) {
        second = Math.floor(t);
        update(second);
      }
      const active = el.ended
        ? -1
        : (clip?.current?.index ?? timings.current.findLastIndex((start) => start <= t));
      if (active !== previous) {
        onActive(active);
        previous = active;
      }
    }
    function run() {
      tick();
      if (!el?.paused) frame = requestAnimationFrame(run);
    }
    function start() {
      cancelAnimationFrame(frame);
      run();
    }
    el.addEventListener("play", start);
    el.addEventListener("seeked", tick);
    el.addEventListener("ended", tick);
    tick();
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("play", start);
      el.removeEventListener("seeked", tick);
      el.removeEventListener("ended", tick);
    };
  }, [audio, clip, onActive]);
  function toggle() {
    if (clip) clip.current = undefined;
    const el = audio.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => fail(true));
    else el.pause();
  }
  const tracks = paths.length ? paths : ["M0 13h516"];
  const chart = tracks.map((d, i) => (
    <svg key={i} viewBox="0 0 516 26" preserveAspectRatio="none" aria-hidden="true">
      <path d={d} />
    </svg>
  ));
  return (
    <footer className="call-timeline" dir="ltr">
      {/* biome-ignore lint/a11y/useMediaCaption: The Transcript tab provides the call text. */}
      <audio
        hidden
        ref={audio}
        src={recording.src}
        onPlay={() => play(true)}
        onPause={() => play(false)}
        onDurationChange={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) duration(e.currentTarget.duration);
        }}
        onError={() => fail(true)}
      />
      <div className="wave-controls">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? "Pause recording" : "Play recording"}
        >
          {playing ? <Pause /> : <Play />}
        </button>
        <div className="wave-key">
          {tracks.length === 2 ? (
            <>
              <span>Agent</span>
              <span>Caller</span>
            </>
          ) : (
            <span>Audio</span>
          )}
        </div>
        <div className="wave-plot">
          <div>{chart}</div>
          <div ref={paint} className="wave-ink">
            {chart}
          </div>
          <div ref={marker} className="wave-head" />
          <input
            ref={seek}
            type="range"
            aria-label="Seek recording"
            aria-valuetext={elapsed(time)}
            min={0}
            max={length || 1}
            step={0.05}
            defaultValue={0}
            disabled={!length}
            onChange={(e) => {
              if (clip) clip.current = undefined;
              if (audio.current) audio.current.currentTime = Number(e.target.value);
            }}
          />
        </div>
      </div>
      <div className="wave-options">
        <span>
          {elapsed(time)} / {elapsed(length)}
        </span>
        <button
          type="button"
          aria-label={`Playback speed ${speed}×`}
          onClick={() => {
            const next = speed === 2 ? 0.75 : speed + 0.25;
            if (audio.current) audio.current.playbackRate = next;
            rate(next);
          }}
        >
          {speed}×
        </button>
        <button
          type="button"
          aria-label={muted ? "Unmute" : "Mute"}
          onClick={() => {
            if (audio.current) audio.current.muted = !muted;
            mute(!muted);
          }}
        >
          {muted ? <VolumeX /> : <Volume2 />}
        </button>
        <a href={recording.src} download="call.wav" aria-label="Download audio">
          <Download />
        </a>
      </div>
      {failed && <div role="alert">Playback unavailable. Download the recording to listen.</div>}
    </footer>
  );
}
