// SPDX-License-Identifier: AGPL-3.0-or-later
export type RetrySettings = { maxRetries: number; retryMinutes: number };
export const defaultRetries: RetrySettings = { maxRetries: 2, retryMinutes: 30 };
export const retryIntervals = [5, 15, 30, 60] as const;

export function missedCall(call: {
  status: string;
  quality?: string | null;
  participation?: string | null;
  userSpeech?: boolean | null;
}) {
  return (
    (call.status === "no_answer" || call.status === "busy") &&
    call.userSpeech !== true &&
    (!call.quality || call.quality === "empty") &&
    (!call.participation || call.participation === "pending")
  );
}
