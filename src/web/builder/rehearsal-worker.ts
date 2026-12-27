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

import {
  AgentState,
  type AsyncAudioInterface,
  ConversationAgent,
  InteractionType,
} from "@sarvam/voice-agents-sdk/browser";
import { type RehearsalGrant, rehearsalBase } from "../../rehearsal";

export type RehearsalEvent =
  | { type: "audio"; pcm: Uint8Array }
  | { type: "interrupt" | "end" | "error" }
  | { type: "state"; state: AgentState }
  | { type: "line"; text: string; user: boolean };

export type RehearsalCommand =
  | { type: "start"; settings: RehearsalGrant }
  | { type: "audio"; pcm: Uint8Array }
  | { type: "mute"; muted: boolean }
  | { type: "stop" };

// One worker per conversation. SDK 0.0.42 checks window.WebSocket to select
// the browser transport and leaves a queue interval running after stop().
// Isolating it also keeps the SDK's URL and transcript logs out of the page.
Object.assign(globalThis, { window: globalThis });
console.log = console.warn = console.error = () => {};

let agent: ConversationAgent | undefined;
let input: Parameters<AsyncAudioInterface["start"]>[0] | undefined;
function emit(event: RehearsalEvent) {
  postMessage(event);
}
function fail() {
  emit({ type: "error" });
}
const audio: AsyncAudioInterface = {
  async start(send) {
    input = send;
  },
  async stop() {
    input = undefined;
  },
  async output(pcm) {
    emit({ type: "audio", pcm });
  },
  interrupt() {
    emit({ type: "interrupt" });
  },
};

async function start({ grant, ...settings }: RehearsalGrant) {
  const client = new ConversationAgent({
    apiKey: "",
    baseUrl: `${rehearsalBase}/`,
    customHeaders: { "X-Boli-Rehearsal": grant },
    config: {
      ...settings,
      user_identifier_type: "custom",
      user_identifier: "rehearsal",
      interaction_type: InteractionType.CALL,
      input_sample_rate: 16000,
      output_sample_rate: 16000,
    },
    audioInterface: audio,
    stateCallback(state) {
      if (state === AgentState.ERROR) fail();
      else emit({ type: "state", state });
    },
    async transcriptCallback(message) {
      emit({ type: "line", user: message.role === "user", text: message.content });
    },
    async endCallback() {
      emit({ type: "end" });
    },
  });
  agent = client;
  await client.start();
  // A socket opening does not yet mean the managed agent accepted the call.
  await client.waitForDisconnect();
  fail();
}

self.onunhandledrejection = (event) => {
  event.preventDefault();
  fail();
};
self.onmessage = ({ data }: MessageEvent<RehearsalCommand>) => {
  switch (data.type) {
    case "start":
      if (!agent) void start(data.settings).catch(fail);
      break;
    case "audio":
      void input?.(data.pcm, data.pcm.byteLength / 2).catch(fail);
      break;
    case "mute":
      if (data.muted) agent?.mute();
      else agent?.unmute();
      break;
    case "stop":
      void agent?.stop().catch(fail);
      break;
  }
};
