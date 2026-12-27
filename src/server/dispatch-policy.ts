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

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { recipientLimit } from "../campaign-plan";

// Explicit validation/authorization failures only. A missing receipt, a timeout
// or an ambiguous provider error must never authorize an automatic redial.
export class DispatchRejected extends Error {}
export function isDispatchRejection(status: number) {
  return [400, 401, 403, 404, 422].includes(status);
}

type Route = {
  SARVAM_ORG_ID: string;
  SARVAM_WORKSPACE_ID: string;
  SARVAM_APP_ID: string;
  SARVAM_APP_VERSION: number;
  SARVAM_CONNECTION_ID: string;
  SARVAM_AGENT_PHONE: string;
  PUBLIC_URL: string;
};

export function routeBinding(config: Route, env: NodeJS.ProcessEnv) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        config.SARVAM_ORG_ID,
        config.SARVAM_WORKSPACE_ID,
        config.SARVAM_APP_ID,
        config.SARVAM_APP_VERSION,
        config.SARVAM_CONNECTION_ID,
        config.SARVAM_AGENT_PHONE,
        config.PUBLIC_URL,
        env.SARVAM_CAMPAIGN_WEBHOOK_ID?.trim() || null,
        env.SARVAM_TURN_TOOLS === "true",
        ...(env.BOLI_VOICE_REVISION ? [env.BOLI_VOICE_REVISION] : []),
      ]),
    )
    .digest("hex");
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export function policy(env: NodeJS.ProcessEnv) {
  const from = time.parse(env.SARVAM_CALL_FROM || "00:00");
  const to = z.union([time, z.literal("24:00")]).parse(env.SARVAM_CALL_TO || "24:00");
  if (from >= to) throw new Error("Calling hours must start and end in order on the same day.");
  return {
    from,
    to,
    dayLimit: z.coerce
      .number()
      .int()
      .positive()
      .max(86400)
      .parse(env.SARVAM_DAILY_LIMIT || 1000),
    cohortLimit: z.coerce
      .number()
      .int()
      .positive()
      .max(recipientLimit)
      .parse(env.SARVAM_COHORT_LIMIT || recipientLimit),
  };
}

export function localTime(time: Date, zone: "UTC" | "Asia/Kolkata" = "Asia/Kolkata") {
  const value = new Date(time.getTime() + (zone === "UTC" ? 0 : 330 * 60000)).toISOString();
  return { day: value.slice(0, 10), time: value.slice(11, 16) };
}

// Both calling modes share the same IST budget day. Reject windows spanning
// that boundary even when the entered times are UTC.
export function allowedHours(limits: ReturnType<typeof policy>, start: Date, end: Date) {
  const first = localTime(start);
  const last = localTime(new Date(end.getTime() - 1));
  return first.day === last.day && first.time >= limits.from && last.time < limits.to;
}

export function digest(key: string, purpose: string, value: unknown) {
  return createHmac("sha256", key)
    .update(JSON.stringify([purpose, value]))
    .digest("hex");
}

// Bind ciphertext to its record. Voice profiles use a separately derived key.
export function sealValue(key: string, runId: string, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    Buffer.from(digest(key, "contact", runId), "hex"),
    iv,
  );
  cipher.setAAD(Buffer.from(runId));
  const bytes = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString("base64url");
}
export function openValue(key: string, runId: string, sealed: string) {
  const bytes = Buffer.from(sealed, "base64url");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(digest(key, "contact", runId), "hex"),
    bytes.subarray(0, 12),
  );
  cipher.setAAD(Buffer.from(runId));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8");
}

export { openValue as openPhone, sealValue as sealPhone };
