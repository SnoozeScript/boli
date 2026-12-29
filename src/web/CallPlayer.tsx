// SPDX-License-Identifier: AGPL-3.0-or-later
import { Download, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";
import { speechFrames } from "./call-timing";

export function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

// Draw a single SVG path from peak amplitudes. Keep the decoded samples out of React state.
export function waveform(samples: Float32Array, right?: Float32Array) {
  const bars = 144;
  const peaks = Array.from({ length: bars }, (_, i) => {
    let peak = 0;
    const end = Math.floor(((i + 1) * samples.length) / bars);
    for (let j = Math.floor((i * samples.length) / bars); j < end; j++)
      peak = Math.max(peak, Math.abs(samples[j] ?? 0), Math.abs(right?.[j] ?? 0));
    return peak;
  });
  const max = Math.max(0.001, ...peaks);
  return peaks
    .map((peak, i) => {
      const height = 1 + Math.round(29 * Math.sqrt(peak / max));
      return `M${i * 4 + 2} ${16 - height / 2}v${height}`;
    })
    .join("");
}

export function CallPlayer({
  src,
  blob,
  audioRef: ref,
  onActivity,
  onError,
}: {
  audioRef: RefObject<HTMLAudioElement | null>;
  onActivity: (channels: boolean[][]) => void;
  src: string;
  blob: Blob;
  onError: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [volume, setVolume] = useState(1);
  const [path, setPath] = useState("");
  useEffect(() => {
    let active = true;
    const audio = ref.current;
    async function draw() {
      const bytes = await blob.arrayBuffer();
      if (!active) return;
      const context = new OfflineAudioContext(1, 1, 8000);
      const buffer = await context.decodeAudioData(bytes);
      if (!active) return;
      const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) =>
        buffer.getChannelData(i),
      );
      setPath(waveform(buffer.getChannelData(0), channels[1]));
      onActivity(channels.map((samples) => speechFrames(samples, buffer.sampleRate)));
    }
    // The seek control also works with a simple progress line if decoding fails.
    void draw().catch(() => {});
    return () => {
      active = false;
      audio?.pause();
    };
  }, [blob, ref, onActivity]);

  function toggle() {
    const audio = ref.current;
    if (!audio) return;
    if (!audio.paused) return audio.pause();
    if (audio.ended) audio.currentTime = 0;
    audio.play().catch((err) => {
      if (err.name !== "AbortError") onError();
    });
  }
  const finished = duration > 0 && time >= duration;
  const progress = duration ? Math.min(time / duration, 1) : 0;
  return (
    <div className="call-player" dir="ltr">
      {/* biome-ignore lint/a11y/useMediaCaption: The transcript follows the player. */}
      <audio
        hidden
        ref={ref}
        src={src}
        preload="metadata"
        onDurationChange={(e) => {
          const seconds = e.currentTarget.duration;
          if (Number.isFinite(seconds)) setDuration(seconds);
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onVolumeChange={(e) => setVolume(e.currentTarget.muted ? 0 : e.currentTarget.volume)}
        onError={onError}
      />
      <button
        className="call-play"
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause recording" : finished ? "Replay recording" : "Play recording"}
      >
        {playing ? (
          <Pause fill="currentColor" />
        ) : finished ? (
          <RotateCcw />
        ) : (
          <Play fill="currentColor" />
        )}
      </button>
      <div className="call-seek">
        <svg aria-hidden="true" viewBox="0 0 576 32" preserveAspectRatio="none">
          <path d={path || "M0 16h576"} />
          <path
            d={path || "M0 16h576"}
            style={{ clipPath: `inset(0 ${100 - progress * 100}% 0 0)` }}
          />
        </svg>
        <i style={{ left: `${progress * 100}%` }} />
        <input
          type="range"
          aria-label="Seek recording"
          min={0}
          max={duration}
          step="0.1"
          value={time}
          disabled={!duration}
          aria-valuetext={`${clock(time)} of ${clock(duration)}`}
          onChange={(e) => {
            const value = e.currentTarget.valueAsNumber;
            if (ref.current) ref.current.currentTime = value;
            setTime(value);
          }}
        />
      </div>
      <div className="call-time">
        {clock(time)} <span>/ {duration ? clock(duration) : "–:––"}</span>
      </div>
      <select
        aria-label="Playback speed"
        defaultValue="1"
        onChange={(e) => {
          if (ref.current) ref.current.playbackRate = Number(e.currentTarget.value);
        }}
      >
        {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
          <option key={rate} value={rate}>
            {rate}×
          </option>
        ))}
      </select>
      <div className="call-volume">
        <button
          type="button"
          aria-label={volume ? "Mute recording" : "Unmute recording"}
          onClick={() => {
            const audio = ref.current;
            if (!audio) return;
            if (!audio.volume) audio.volume = 1;
            audio.muted = volume > 0;
          }}
        >
          {volume ? <Volume2 /> : <VolumeX />}
        </button>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          aria-label="Recording volume"
          value={volume}
          onChange={(e) => {
            const audio = ref.current;
            if (!audio) return;
            audio.muted = false;
            audio.volume = e.currentTarget.valueAsNumber;
          }}
        />
      </div>
      <a href={src} download="call.wav" aria-label="Download recording" title="Download recording">
        <Download size={17} />
      </a>
    </div>
  );
}
