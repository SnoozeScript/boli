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

import type { Form } from "../../builder";
import { type RehearsalGrant, rehearsalBase, rehearsalLimit } from "../../rehearsal";
import type { RehearsalCommand, RehearsalEvent } from "./rehearsal-worker";

export type Session = { mute: (muted: boolean) => void; stop: () => void };

export function rehearse(
  body: { form: Form; version: number; participationFieldId?: string },
  receive: (event: RehearsalEvent) => void,
  finish: (error?: string) => void,
): Session {
  const abort = new AbortController();
  const signal = abort.signal;
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let capture: AudioWorkletNode | undefined;
  let worker: Worker | undefined;
  let connected = false;
  let muted = false;
  let next = 0;
  const playing = new Set<AudioBufferSourceNode>();
  function interrupt() {
    for (const source of playing) source.stop();
    playing.clear();
    next = 0;
  }
  function play(pcm: Uint8Array) {
    if (!context || !pcm.length) return;
    const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 2);
    const clip = context.createBuffer(1, samples.length, 16000);
    const channel = clip.getChannelData(0);
    for (let i = 0; i < samples.length; i++) channel[i] = (samples[i] ?? 0) / 32768;
    const source = context.createBufferSource();
    source.buffer = clip;
    source.connect(context.destination);
    playing.add(source);
    source.onended = () => playing.delete(source);
    next = Math.max(context.currentTime, next);
    source.start(next);
    next += clip.duration;
  }
  function send(command: RehearsalCommand) {
    worker?.postMessage(command);
  }
  function hidden() {
    if (document.hidden) stop("Rehearsal ended when the page was hidden.");
  }
  function leave() {
    stop();
  }
  function failure() {
    stop("The agent connection was interrupted. Check the published version and try again.");
  }
  let timeout = setTimeout(() => stop("Microphone setup timed out."), 60_000);
  const session = {
    stop: leave,
    mute(value: boolean) {
      muted = value;
      for (const track of stream?.getAudioTracks() ?? []) track.enabled = !muted;
      send({ type: "mute", muted });
    },
  };
  function stop(error?: string) {
    if (signal.aborted) return;
    abort.abort();
    clearTimeout(timeout);
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", leave);
    for (const track of stream?.getTracks() ?? []) track.stop();
    capture?.port.close();
    capture?.disconnect();
    interrupt();
    void context?.close().catch(() => {});
    if (worker) {
      const client = worker;
      client.onmessage = () => client.terminate();
      send({ type: "stop" });
      setTimeout(() => client.terminate(), 150);
    }
    finish(error);
  }

  async function start() {
    if (signal.aborted) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext || !window.AudioWorkletNode)
      return stop("Open Boli over HTTPS in a browser with microphone access.");
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    context = new AudioContext({ sampleRate: 16000 });
    await context.resume();
    if (signal.aborted) return;
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    if (signal.aborted) {
      for (const track of mic.getTracks()) track.stop();
      return;
    }
    stream = mic;
    for (const track of mic.getTracks()) track.onended = () => stop("Microphone disconnected.");
    await context.audioWorklet.addModule(
      new URL("./rehearsal-capture.js?no-inline", import.meta.url),
    );
    if (signal.aborted) return;
    capture = new AudioWorkletNode(context, "boli-rehearsal");
    capture.port.onmessage = ({ data }: MessageEvent<Uint8Array>) => {
      if (connected && !muted && !signal.aborted) send({ type: "audio", pcm: data });
    };
    context.createMediaStreamSource(mic).connect(capture);
    capture.connect(context.destination);
    clearTimeout(timeout);
    timeout = setTimeout(() => stop("The agent took too long to connect."), 30_000);
    const response = await fetch(`${rehearsalBase}/sessions`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      return stop(result?.error || "Could not start a rehearsal.");
    }
    const settings: RehearsalGrant = await response.json();
    if (signal.aborted) return;
    worker = new Worker(new URL("./rehearsal-worker.ts", import.meta.url), { type: "module" });
    worker.onerror = failure;
    worker.onmessage = ({ data }: MessageEvent<RehearsalEvent>) => {
      if (signal.aborted) return;
      if (data.type === "error") return failure();
      if (data.type === "end") return stop();
      if (data.type === "interrupt") return interrupt();
      if (data.type === "audio") return play(data.pcm);
      if (data.type === "state" && data.state === "connected" && !connected) {
        connected = true;
        clearTimeout(timeout);
        timeout = setTimeout(
          () => stop("The five-minute rehearsal limit was reached."),
          rehearsalLimit * 1000,
        );
      }
      receive(data);
    };
    send({ type: "start", settings });
  }
  void Promise.resolve()
    .then(start)
    .catch((error) => {
      if (error.name === "NotAllowedError") stop("Allow microphone access and try again.");
      else if (error.name === "NotFoundError") stop("Connect a microphone and try again.");
      else if (error.name === "NotReadableError")
        stop("Check that another app isn’t using the microphone.");
      else failure();
    });
  return session;
}
