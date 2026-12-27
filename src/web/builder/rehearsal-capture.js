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

// Same-origin AudioWorklet. AudioContext resamples to the agent's 16 kHz rate.
// Post a 30 ms frame instead of forwarding each 128-sample rendering quantum.
class RehearsalCapture extends AudioWorkletProcessor {
  samples = new Int16Array(480);
  offset = 0;
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      const value = Math.max(-1, Math.min(1, sample));
      this.samples[this.offset++] = Math.round(value < 0 ? value * 32768 : value * 32767);
      if (this.offset === this.samples.length) {
        this.port.postMessage(new Uint8Array(this.samples.buffer));
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("boli-rehearsal", RehearsalCapture);
