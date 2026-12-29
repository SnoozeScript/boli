// SPDX-License-Identifier: AGPL-3.0-or-later
export const hidden = "[redacted]";

export function safeText(value: string) {
  return value
    .replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+|[a-z0-9_+/=-]{28,}/giu, hidden)
    .replace(/(?:\+?\p{Nd}[\s()./–-]*){7,}/gu, hidden)
    .replace(/\b(?:api[-_ ]?key|secret|password|token|bearer)\s*[:=]?\s*\S+/giu, hidden);
}

export function chatTitle(prompt: string) {
  return safeText(prompt.replace(/\s+/gu, " ")).slice(0, 100);
}
