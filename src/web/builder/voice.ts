import { useEffect, useRef, useState } from "react";
import type { Field } from "../../builder";
import { type Draft, hasVoice, speechLocales } from "../../shared";
import type { TurnResult } from "../../voice-survey";

type Language = Draft["language"];
type Player = { stop: () => void; play: () => void };
type Recognition = {
  lang: string;
  start: () => void;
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
  turn?: TurnResult,
) {
  const player = useRef<Player | null>(null);
  const [state, setState] = useState<"loading" | "playing" | "idle">("loading");
  const [error, setError] = useState("");
  useEffect(() => {
    const text = turn?.action === "repeat" ? prompt : turn?.reply || prompt;
    const controller = new AbortController();
    const signal = controller.signal;
    const idle = () => {
      if (!signal.aborted) setState("idle");
    };
    const fail = (message: string) => {
      if (signal.aborted) return;
      setError(message);
      idle();
    };
    const start = () => {
      setError("");
      setState("playing");
    };
    let url: string | undefined;
    async function load() {
      setState("loading");
      setError("");
      if (!sarvam || !hasVoice(language)) {
        const synth = window.speechSynthesis;
        if (!synth) return fail("Voice playback is unavailable. Read the question below.");
        player.current = {
          play() {
            synth.cancel();
            start();
            const utterance = new SpeechSynthesisUtterance(text);
            utterance.lang = speechLocales[language];
            utterance.rate = 0.94;
            utterance.onend = idle;
            utterance.onerror = (e) => {
              if (!["canceled", "interrupted"].includes(e.error))
                fail("Browser voice unavailable. You can still answer below.");
            };
            synth.speak(utterance);
          },
          stop() {
            synth.cancel();
            idle();
          },
        };
      } else {
        const response = await demo("speak", JSON.stringify({ language, text }), signal);
        const blob = await response.blob();
        if (signal.aborted) return;
        url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = idle;
        player.current = {
          play() {
            start();
            audio.currentTime = 0;
            audio.play().catch((e) => {
              if (e.name !== "AbortError")
                fail(
                  e.name === "NotAllowedError"
                    ? "Tap Replay to hear the question."
                    : "Could not play this question. You can still answer below.",
                );
            });
          },
          stop() {
            audio.pause();
            idle();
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
      if (url) URL.revokeObjectURL(url);
    };
  }, [language, prompt, sarvam, turn]);
  return { state, error, player: player.current };
}

const formats = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"];
export function useMicrophone(
  language: Language,
  sarvam: boolean,
  question: Field,
  onAnswer: (text: string, turn?: TurnResult) => void,
) {
  const speech = window as SpeechWindow;
  const Recognizer = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
  const format =
    typeof MediaRecorder !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
      ? formats.find((m) => MediaRecorder.isTypeSupported(m))
      : undefined;
  const [status, setStatus] = useState<"ready" | "requesting" | "listening" | "transcribing">(
    "ready",
  );
  const [error, setError] = useState("");
  const [heard, setHeard] = useState<{
    transcript: string;
    detected?: Language;
    turn?: TurnResult;
  }>();
  const active = useRef<AbortController | null>(null);
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => active.current?.abort(), []);

  async function record() {
    if (status === "listening") return stop.current();
    if (status !== "ready") return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setError("");
    function finish(message = "") {
      if (signal.aborted) return;
      controller.abort();
      setStatus("ready");
      setError(message);
    }
    function accept(text: string) {
      if (signal.aborted) return;
      if (!text.trim()) return finish("No speech detected. Try again or type your answer.");
      onAnswer(text.trim());
      finish();
    }
    try {
      if (!sarvam && Recognizer) {
        const rec = new Recognizer();
        rec.lang = speechLocales[language];
        rec.onresult = (e) => accept(e.results[0]?.[0]?.transcript ?? "");
        rec.onend = () => finish();
        rec.onerror = () => finish("Could not hear an answer. Try again or type it.");
        signal.addEventListener("abort", () => rec.abort(), { once: true });
        stop.current = () => finish();
        setStatus("listening");
        rec.start();
        return;
      }
      if (!sarvam || !format) return;
      setStatus("requesting");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const release = () => {
        for (const track of stream.getTracks()) track.stop();
      };
      if (signal.aborted) return release();
      signal.addEventListener("abort", release, { once: true });
      const recorder = new MediaRecorder(stream, { mimeType: format, audioBitsPerSecond: 48000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onerror = () => finish("Recording failed. Try again or type your answer.");
      recorder.onstop = async () => {
        release();
        if (signal.aborted) return;
        setStatus("transcribing");
        clearTimeout(timeout);
        const clip = new Blob(chunks, { type: format.split(";")[0] });
        if (!clip.size || clip.size > 1024 * 1024) return finish("Try recording a shorter answer.");
        try {
          const response = await demo(`transcribe/${language}`, clip, signal);
          const result = await response.json();
          if (signal.aborted) return;
          let turn: TurnResult | undefined;
          try {
            const response = await demo(
              "turn",
              JSON.stringify({
                language,
                question,
                transcript: result.transcript,
                detected: result.detected,
              }),
              signal,
            );
            turn = await response.json();
          } catch {
            // Keep the raw transcript usable during a reasoning outage.
          }
          if (signal.aborted) return;
          setHeard({ ...result, turn });
          onAnswer(result.transcript, turn);
          finish(turn ? "" : "Review the transcript. The agent could not interpret it.");
        } catch (e) {
          finish(e instanceof Error ? e.message : "Could not transcribe the recording.");
        }
      };
      stop.current = () => {
        if (recorder.state === "recording") recorder.stop();
      };
      const timeout = setTimeout(stop.current, 25000);
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timeout);
          stop.current();
        },
        { once: true },
      );
      recorder.start();
      setStatus("listening");
    } catch {
      finish("Microphone unavailable. Check browser permissions or type your answer.");
    }
  }
  return { supported: sarvam ? !!format : !!Recognizer, status, error, record, heard };
}
