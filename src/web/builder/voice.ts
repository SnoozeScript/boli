/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { hasVoice, type Language, speechLocales } from "../../shared";

type Recognition = {
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
};
type SpeechWindow = {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

export async function demo(path: string, body: Blob | string, signal: AbortSignal) {
  const response = await fetch(`/api/workspace/demo/${path}`, {
    method: "POST",
    signal,
    body,
    headers: { "Content-Type": typeof body === "string" ? "application/json" : body.type },
  });
  if (!response.ok) {
    const info = await response.json().catch(() => null);
    throw new Error(info?.error || "Demo unavailable. Please try again.");
  }
  return response;
}

export function usePlayback(
  language: Language,
  prompt: string,
  sarvam: boolean,
  enabled: boolean,
  onEnd: () => void,
  sessionAudio?: React.RefObject<HTMLAudioElement | null>,
) {
  const notify = useEffectEvent(onEnd);
  const player = useRef<{ stop: () => void; play: () => void } | null>(null);
  const [state, setState] = useState<"loading" | "playing" | "idle">("idle");
  const [error, setError] = useState("");
  useEffect(() => {
    setError("");
    setState("idle");
    if (!enabled || !prompt) return;
    const controller = new AbortController();
    const signal = controller.signal;
    let playing = false;
    const end = () => {
      if (signal.aborted || !playing) return;
      playing = false;
      setState("idle");
      notify();
    };
    const stop = () => {
      playing = false;
      if (!signal.aborted) setState("idle");
    };
    const fail = (message: string) => {
      if (signal.aborted) return;
      setError(message);
      stop();
    };
    const start = () => {
      playing = true;
      setError("");
      setState("playing");
    };
    let url: string | undefined;
    async function load() {
      setState("loading");
      if (!sarvam || !hasVoice(language)) {
        const synth = window.speechSynthesis;
        if (!synth) return fail("Voice playback is unavailable. You can still type.");
        let utterance: SpeechSynthesisUtterance | undefined;
        player.current = {
          play() {
            start();
            utterance = new SpeechSynthesisUtterance(prompt);
            const locale = speechLocales[language];
            const voices = synth.getVoices();
            const base = locale.split("-")[0];
            const match =
              voices.find((voice) => voice.lang === locale) ??
              voices.find((voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === base);
            if (voices.length && !match) {
              fail("Your browser has no voice for this language. You can still type.");
              return;
            }
            if (match) utterance.voice = match;
            utterance.lang = match?.lang ?? locale;
            utterance.rate = 0.94;
            utterance.onend = end;
            utterance.onerror = (e) => {
              if (!["canceled", "interrupted"].includes(e.error))
                fail("Browser voice unavailable. You can still type.");
            };
            synth.speak(utterance);
          },
          stop() {
            if (playing) {
              if (utterance) {
                utterance.onend = null;
                utterance.onerror = null;
              }
              stop();
              synth.cancel();
            }
          },
        };
      } else {
        const response = await demo("speak", JSON.stringify({ language, text: prompt }), signal);
        const blob = await response.blob();
        if (signal.aborted) return;
        url = URL.createObjectURL(blob);
        const audio = sessionAudio?.current ?? new Audio();
        if (sessionAudio) sessionAudio.current = audio;
        audio.src = url;
        audio.onended = end;
        audio.onerror = () => fail("Audio unavailable. You can still type.");
        player.current = {
          play() {
            start();
            audio.currentTime = 0;
            audio.play().catch((e) => {
              if (e.name !== "AbortError") fail("Tap Replay to hear the question.");
            });
          },
          stop() {
            stop();
            audio.pause();
          },
        };
      }
      player.current.play();
    }
    load().catch((e) => fail(e instanceof Error ? e.message : "Question audio unavailable."));
    return () => {
      controller.abort();
      player.current?.stop();
      player.current = null;
      if (url) {
        if (sessionAudio?.current) {
          sessionAudio.current.onended = null;
          sessionAudio.current.onerror = null;
          sessionAudio.current.removeAttribute("src");
        }
        URL.revokeObjectURL(url);
      }
    };
  }, [language, prompt, sarvam, enabled, sessionAudio]);
  return { state, error, player: player.current };
}

const formats = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"];
function format() {
  return typeof MediaRecorder !== "undefined" &&
    typeof MediaRecorder.isTypeSupported === "function" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
    ? formats.find((m) => MediaRecorder.isTypeSupported(m))
    : undefined;
}
function recognizer() {
  const speech: SpeechWindow = typeof window === "undefined" ? {} : (window as SpeechWindow);
  return speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
}
export function canListen(sarvam: boolean) {
  return sarvam ? !!format() : !!recognizer();
}

// Require more than a transient click before a pause can end an utterance.
export function speechBoundary() {
  let hits = 0;
  let last = 0;
  return (rms: number, now: number) => {
    if (rms > 0.018) {
      hits = now - last > 350 && hits < 2 ? 1 : hits + 1;
      last = now;
    }
    return hits >= 2 && now - last >= 1150;
  };
}

function meter(
  stream: MediaStream,
  end: () => void,
  level: (v: number) => void,
  signal: AbortSignal,
) {
  if (typeof AudioContext === "undefined") return;
  const context = new AudioContext();
  signal.addEventListener("abort", () => void context.close(), { once: true });
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const done = speechBoundary();
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const value of samples) sum += value * value;
    const rms = Math.sqrt(sum / samples.length);
    level(Math.min(1, rms * 10));
    if (done(rms, performance.now())) end();
  }, 80);
  signal.addEventListener(
    "abort",
    () => {
      clearInterval(timer);
    },
    { once: true },
  );
  void context.resume().catch(() => {});
}

export function useMicrophone(
  language: Language,
  sarvam: boolean,
  enabled: boolean,
  onAnswer: (text: string, detected?: Language) => void,
) {
  const [status, setStatus] = useState<"ready" | "requesting" | "listening" | "transcribing">(
    "ready",
  );
  const [level, setLevel] = useState(0);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const complete = useRef<() => void>(() => {});
  useEffect(() => {
    if (!enabled) {
      setStatus("ready");
      setLevel(0);
    }
    return () => active.current?.abort();
  }, [enabled]);

  function cancel() {
    active.current?.abort();
    setStatus("ready");
    setError("");
    setLevel(0);
  }

  async function record() {
    if (!enabled || document.hidden || (active.current && !active.current.signal.aborted)) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setError("");
    function finish(message = "") {
      if (signal.aborted) return;
      controller.abort();
      setStatus("ready");
      setLevel(0);
      setError(message);
    }
    function accept(text: string, detected?: Language) {
      if (signal.aborted) return;
      if (document.hidden) return finish();
      if (!text.trim()) return finish("No speech detected. Try again or type a reply.");
      finish();
      onAnswer(text.trim(), detected);
    }
    try {
      const Recognizer = recognizer();
      if (!sarvam && Recognizer) {
        const rec = new Recognizer();
        rec.lang = speechLocales[language];
        rec.onresult = (e) => accept(e.results[0]?.[0]?.transcript ?? "");
        rec.onend = () => finish();
        rec.onerror = () => finish("Could not hear an answer. Try again or type it.");
        signal.addEventListener("abort", () => rec.abort(), { once: true });
        complete.current = () => rec.stop();
        setStatus("listening");
        rec.start();
        const timeout = setTimeout(() => finish(), 25000);
        signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
        return;
      }
      const mime = format();
      if (!sarvam || !mime) return finish("Voice input is unavailable. Type a reply.");
      setStatus("requesting");
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      const monitoring = new AbortController();
      const release = () => {
        monitoring.abort();
        for (const track of stream.getTracks()) track.stop();
      };
      if (signal.aborted || document.hidden) {
        release();
        return finish();
      }
      signal.addEventListener("abort", release, { once: true });
      const recorder = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => finish("Recording failed. Try again or type your answer.");
      recorder.onstop = async () => {
        release();
        if (signal.aborted || document.hidden) return finish();
        setStatus("transcribing");
        setLevel(0);
        const clip = new Blob(chunks, { type: mime.split(";")[0] });
        if (!clip.size || clip.size > 1024 * 1024) return finish("Try recording a shorter answer.");
        try {
          const response = await demo(`transcribe/${language}`, clip, signal);
          const result = await response.json();
          accept(result.transcript, result.detected);
        } catch (e) {
          finish(e instanceof Error ? e.message : "Could not transcribe the recording.");
        }
      };
      complete.current = () => {
        if (recorder.state === "recording") recorder.stop();
      };
      const timeout = setTimeout(complete.current, 25000);
      monitoring.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
      recorder.start();
      setStatus("listening");
      try {
        meter(stream, complete.current, setLevel, monitoring.signal);
      } catch {
        // Browsers without Web Audio can still stop the recording manually.
      }
    } catch {
      finish("Microphone unavailable. Check permissions or type your answer.");
    }
  }
  return { status, error, level, record, cancel, send: () => complete.current() };
}
