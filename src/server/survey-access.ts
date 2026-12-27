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

import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { DispatchTx } from "./dispatch";
import { calls, campaigns, dispatchJobs, surveysTable as surveys } from "./schema";

// History can still read deleted surveys. New work must belong to the owner and be active.
export function activeSurvey(uid: string, id?: string) {
  return and(
    eq(surveys.ownerId, uid),
    isNull(surveys.deletedAt),
    id === undefined ? undefined : eq(surveys.id, id),
  );
}

// Hold the survey until the reservation is recorded. A concurrent delete either
// finishes first or sees the pending call when it acquires its update lock.
export async function lockActiveSurvey(tx: DispatchTx, owner: string, id: string) {
  const [survey] = await tx.select().from(surveys).where(activeSurvey(owner, id)).for("share");
  return survey;
}

// The dispatch queue is authoritative for worker-backed jobs. Also check
// legacy calls and campaigns that were reserved without a dispatch job.
export async function hasPendingCalls(tx: DispatchTx, surveyId: string) {
  const [pending] = await tx
    .select({ id: dispatchJobs.id })
    .from(dispatchJobs)
    .where(
      and(
        eq(dispatchJobs.surveyId, surveyId),
        notInArray(dispatchJobs.state, ["finished", "blocked", "rejected"]),
      ),
    )
    .unionAll(
      tx
        .select({ id: calls.id })
        .from(calls)
        .where(
          and(
            eq(calls.surveyId, surveyId),
            eq(calls.mode, "phone"),
            isNull(calls.finishedAt),
            inArray(calls.status, ["pending", "submitted", "unknown"]),
          ),
        ),
    )
    .unionAll(
      tx
        .select({ id: campaigns.id })
        .from(campaigns)
        .where(
          and(
            eq(campaigns.surveyId, surveyId),
            // Campaign descriptions include the import state after " · ".
            inArray(sql`split_part(${campaigns.status}, ' · ', 1)`, [
              "pending",
              "queued",
              "scheduled",
              "active",
              "paused",
              "unknown",
            ]),
          ),
        ),
    )
    .limit(1);
  return !!pending;
}
